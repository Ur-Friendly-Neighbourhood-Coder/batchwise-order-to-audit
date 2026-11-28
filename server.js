// Batchwise local demo server. All stock balances are opening quantities plus ledger movements.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const ROOT = __dirname;
const DB = new DatabaseSync(path.join(ROOT, 'data.sqlite'));
DB.exec(`PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS items(id TEXT PRIMARY KEY,name TEXT,category TEXT,unit TEXT,opening REAL,rate REAL);
CREATE TABLE IF NOT EXISTS movements(id INTEGER PRIMARY KEY,at TEXT DEFAULT CURRENT_TIMESTAMP,item_id TEXT REFERENCES items(id),qty REAL,unit TEXT,kind TEXT,source TEXT,note TEXT);
CREATE TABLE IF NOT EXISTS productions(id INTEGER PRIMARY KEY,product_id TEXT,expected INTEGER,actual INTEGER,oil_expected REAL,oil_actual REAL,material_cost REAL,overhead REAL,cost_per_packet REAL);
CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY,customer TEXT,state TEXT,qty INTEGER,shortage INTEGER,place TEXT);
CREATE TABLE IF NOT EXISTS invoices(id TEXT PRIMARY KEY,order_id TEXT,customer TEXT,taxable REAL,cgst REAL,sgst REAL,igst REAL,total REAL);
CREATE TABLE IF NOT EXISTS payments(id INTEGER PRIMARY KEY,invoice_id TEXT,amount REAL);
CREATE TABLE IF NOT EXISTS customers(id TEXT PRIMARY KEY,name TEXT UNIQUE,type TEXT,state TEXT,price REAL DEFAULT 50);
CREATE TABLE IF NOT EXISTS purchases(id TEXT PRIMARY KEY,supplier TEXT,item_id TEXT REFERENCES items(id),qty REAL,unit TEXT,rate REAL,total REAL,at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS users(username TEXT PRIMARY KEY,display_name TEXT NOT NULL,role TEXT NOT NULL,salt TEXT NOT NULL,password_hash TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS audit_log(id INTEGER PRIMARY KEY,at TEXT DEFAULT CURRENT_TIMESTAMP,actor TEXT,role TEXT,action TEXT,entity TEXT,entity_id TEXT,detail TEXT);
CREATE TABLE IF NOT EXISTS bom_lines(product_id TEXT NOT NULL,input_item_id TEXT NOT NULL,qty_per_batch REAL NOT NULL,PRIMARY KEY(product_id,input_item_id));
`);

const rows = (sql, ...args) => DB.prepare(sql).all(...args);
const one = (sql, ...args) => DB.prepare(sql).get(...args);
function ensureColumn(table, column, definition) {
  if (!rows(`PRAGMA table_info(${table})`).some(x => x.name === column)) DB.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}
ensureColumn('items', 'sell_price', 'REAL NOT NULL DEFAULT 50');
ensureColumn('items', 'rate_paisa', 'REAL NOT NULL DEFAULT 0');
ensureColumn('items', 'yield_per_batch', 'INTEGER NOT NULL DEFAULT 200');
ensureColumn('orders', 'salesman', "TEXT NOT NULL DEFAULT 'Sales team'");
ensureColumn('orders', 'price', 'REAL NOT NULL DEFAULT 50');
ensureColumn('productions', 'flour_actual', 'REAL NOT NULL DEFAULT 40');
ensureColumn('productions', 'spice_actual', 'REAL NOT NULL DEFAULT 1.2');
ensureColumn('productions', 'pouches_damaged', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('productions', 'cartons_used', 'INTEGER NOT NULL DEFAULT 10');
ensureColumn('productions', 'labour_cost', 'REAL NOT NULL DEFAULT 0');
ensureColumn('productions', 'power_cost', 'REAL NOT NULL DEFAULT 0');
ensureColumn('productions', 'flour_expected', 'REAL NOT NULL DEFAULT 40');
ensureColumn('productions', 'spice_expected', 'REAL NOT NULL DEFAULT 1.2');
ensureColumn('productions', 'pouches_expected', 'INTEGER NOT NULL DEFAULT 200');
ensureColumn('productions', 'cartons_expected', 'INTEGER NOT NULL DEFAULT 10');
ensureColumn('invoices', 'taxable_paisa', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('invoices', 'cgst_paisa', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('invoices', 'sgst_paisa', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('invoices', 'igst_paisa', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('invoices', 'total_paisa', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('payments', 'amount_paisa', 'INTEGER NOT NULL DEFAULT 0');
DB.exec("UPDATE items SET rate_paisa=rate*100 WHERE rate_paisa=0 AND rate>0;");
DB.exec("UPDATE invoices SET taxable_paisa=ROUND(taxable*100),cgst_paisa=ROUND(cgst*100),sgst_paisa=ROUND(sgst*100),igst_paisa=ROUND(igst*100),total_paisa=ROUND(total*100) WHERE total_paisa=0 AND total>0;");
DB.exec("UPDATE payments SET amount_paisa=ROUND(amount*100) WHERE amount_paisa=0 AND amount>0;");

const seedItem = DB.prepare('INSERT OR IGNORE INTO items(id,name,category,unit,opening,rate,sell_price,rate_paisa) VALUES(?,?,?,?,?,?,?,?)');
for (const x of [
  ['flour','Flour','Raw material','kg',100,42,0,4200],['oil','Cooking oil','Raw material','L',30,140,0,14000],
  ['spice','Salt & spice mix','Raw material','kg',5,200,0,20000],['pouch','200 g pouch','Packaging','piece',500,2.5,0,250],
  ['carton','Carton (20 packets)','Packaging','piece',30,15,0,1500],['murukku','Murukku 200 g','Finished goods','packet',50,25,50,2500]
]) seedItem.run(...x);
DB.prepare("UPDATE items SET yield_per_batch=200 WHERE id='murukku' AND yield_per_batch=0").run();
for(const [itemId,qty] of [['flour',40],['oil',10],['spice',1.2],['pouch',200],['carton',10]])
  DB.prepare('INSERT OR IGNORE INTO bom_lines(product_id,input_item_id,qty_per_batch) VALUES(?,?,?)').run('murukku',itemId,qty);
for (const x of [['retailer-a','Retailer A','Retailer','Tamil Nadu',50],['distributor-b','Distributor B','Distributor','Karnataka',50],['retailer-c','Lakshmi Stores','Retailer','Tamil Nadu',50]])
  DB.prepare('INSERT OR IGNORE INTO customers(id,name,type,state,price) VALUES(?,?,?,?,?)').run(...x);
for (const [username,display,role] of [['admin','Ravi Kumar','admin'],['salesman-a','Salesman A','salesman'],['production','Kannan','production'],['accountant','Meena','accountant'],['owner','Owner','owner']]) {
  if(!one('SELECT username FROM users WHERE username=?',username)) {
    const salt=crypto.randomBytes(16).toString('hex'), hash=crypto.scryptSync('demo123',salt,64).toString('hex');
    DB.prepare('INSERT INTO users(username,display_name,role,salt,password_hash) VALUES(?,?,?,?,?)').run(username,display,role,salt,hash);
  }
}
const sessions=new Map();
function userFromRequest(req){const cookie=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('batchwise_session='));return cookie?sessions.get(cookie.slice('batchwise_session='.length))||null:null;}
function publicUser(user){return user?{username:user.username,name:user.display_name,role:user.role}:null;}
function logAction(user,action,entity,id,detail=''){
  DB.prepare('INSERT INTO audit_log(actor,role,action,entity,entity_id,detail) VALUES(?,?,?,?,?,?)')
    .run(user.display_name,user.role,action,entity,id,String(detail).slice(0,500));
}

const toPaisa = value => Math.round((Number(value) + Number.EPSILON) * 100);
const fromPaisa = value => Number(value || 0) / 100;
function inTransaction(fn) { DB.exec('BEGIN IMMEDIATE'); try { const result=fn(); DB.exec('COMMIT'); return result; } catch(e) { DB.exec('ROLLBACK'); throw e; } }
function getStock(itemId) {
  return one('SELECT i.opening+COALESCE(SUM(m.qty),0) balance,i.unit,i.rate_paisa FROM items i LEFT JOIN movements m ON m.item_id=i.id WHERE i.id=? GROUP BY i.id',itemId);
}
function addMovement(itemId, qty, kind, source, note) {
  const item=one('SELECT unit FROM items WHERE id=?',itemId); if(!item) throw Error('That stock item does not exist.');
  DB.prepare('INSERT INTO movements(item_id,qty,unit,kind,source,note) VALUES(?,?,?,?,?,?)').run(itemId,qty,item.unit,kind,source,note);
}
function nextId(prefix, table) { return `${prefix}-${String(one(`SELECT COUNT(*) n FROM ${table}`).n+1).padStart(4,'0')}`; }
function stock() {
  return rows(`SELECT i.id,i.name,i.category,i.unit,i.opening+COALESCE(SUM(m.qty),0) balance,i.rate,i.sell_price
    FROM items i LEFT JOIN movements m ON m.item_id=i.id GROUP BY i.id ORDER BY CASE i.category WHEN 'Raw material' THEN 1 WHEN 'Packaging' THEN 2 ELSE 3 END,i.name`);
}
function summary(user) {
  const inv=rows(`SELECT i.*,COALESCE(p.paid_paisa,0) paid_paisa FROM invoices i LEFT JOIN
    (SELECT invoice_id,SUM(amount_paisa) paid_paisa FROM payments GROUP BY invoice_id) p ON p.invoice_id=i.id ORDER BY i.rowid`)
    .map(i=>({...i,paid:fromPaisa(i.paid_paisa),outstanding:fromPaisa(i.total_paisa-i.paid_paisa)}));
  const total=inv.reduce((s,i)=>s+i.total_paisa,0), paid=inv.reduce((s,i)=>s+i.paid_paisa,0);
  const production=one('SELECT * FROM productions ORDER BY id DESC LIMIT 1');
  let orders=rows('SELECT * FROM orders ORDER BY rowid'), allStock=stock();
  const finished=allStock.find(i=>i.id==='murukku')?.balance||0;
  orders=orders.map(o=>o.state==='Submitted'?{...o,shortage:Math.max(0,o.qty-finished)}:o);
  let purchases=rows('SELECT * FROM purchases ORDER BY rowid'), productionRuns=rows('SELECT * FROM productions ORDER BY id DESC');
  let ledger=rows(`SELECT id,at,item_id,qty,unit,kind,source,note,name FROM (SELECT -i.rowid id,'' at,i.id item_id,i.opening qty,i.unit,'Opening balance' kind,'OPENING' source,'Seeded opening stock' note,i.name FROM items i UNION ALL SELECT m.id,m.at,m.item_id,m.qty,m.unit,m.kind,m.source,m.note,i.name FROM movements m JOIN items i ON i.id=m.item_id) ORDER BY id`);
  let visibleInvoices=inv, visibleStock=allStock,visibleSales=total,visiblePaid=paid;
  if(user?.role==='salesman'){
    orders=orders.filter(o=>o.salesman===user.display_name);const ownIds=new Set(orders.map(o=>o.id));visibleInvoices=inv.filter(i=>ownIds.has(i.order_id));visibleSales=visibleInvoices.reduce((s,i)=>s+i.total_paisa,0);visiblePaid=visibleInvoices.reduce((s,i)=>s+i.paid_paisa,0);
    visibleStock=allStock.filter(i=>i.id==='murukku');purchases=[];productionRuns=[];ledger=[];
  } else if(user?.role==='production') { orders=[];visibleInvoices=[];visibleSales=0;visiblePaid=0; }
  const auditLog=['admin','accountant','owner'].includes(user?.role)?rows('SELECT * FROM audit_log ORDER BY id DESC LIMIT 200'):[];
  return {stock:visibleStock,sales:fromPaisa(visibleSales),paid:fromPaisa(visiblePaid),outstanding:fromPaisa(visibleSales-visiblePaid),orders,invoices:visibleInvoices,production:user?.role==='salesman'?null:production,
    customers:rows('SELECT * FROM customers ORDER BY name'),products:rows("SELECT id,name,sell_price,yield_per_batch FROM items WHERE category='Finished goods' ORDER BY name"),
    bom:rows('SELECT b.product_id,b.input_item_id,i.name item_name,i.unit,b.qty_per_batch FROM bom_lines b JOIN items i ON i.id=b.input_item_id ORDER BY b.rowid'),
    purchases,productionRuns,ledger,auditLog,user:publicUser(user)};
}
function reset() {
  DB.exec('DELETE FROM payments; DELETE FROM invoices; DELETE FROM orders; DELETE FROM productions; DELETE FROM purchases; DELETE FROM movements;');
  DB.exec("UPDATE items SET opening=CASE id WHEN 'flour' THEN 100 WHEN 'oil' THEN 30 WHEN 'spice' THEN 5 WHEN 'pouch' THEN 500 WHEN 'carton' THEN 30 WHEN 'murukku' THEN 50 END, rate=CASE id WHEN 'flour' THEN 42 WHEN 'oil' THEN 140 WHEN 'spice' THEN 200 WHEN 'pouch' THEN 2.5 WHEN 'carton' THEN 15 WHEN 'murukku' THEN 25 END,rate_paisa=CASE id WHEN 'flour' THEN 4200 WHEN 'oil' THEN 14000 WHEN 'spice' THEN 20000 WHEN 'pouch' THEN 250 WHEN 'carton' THEN 1500 WHEN 'murukku' THEN 2500 END;");
}
function recordPurchase(b) {
  const item=one("SELECT * FROM items WHERE id=? AND category IN ('Raw material','Packaging')",String(b.itemId||''));
  const qty=Number(b.qty), unitRate=toPaisa(b.rate);
  if(!item||!Number.isFinite(qty)||qty<=0||unitRate<=0) throw Error('Choose an item and enter a quantity and rate greater than zero.');
  const supplier=String(b.supplier||'').trim(); if(!supplier) throw Error('Add the supplier name.');
  return inTransaction(()=>{
    const current=getStock(item.id), beforeValue=Math.round(current.balance*current.rate_paisa), addedValue=Math.round(qty*unitRate), afterQty=current.balance+qty;
    const newRate=afterQty>0?(beforeValue+addedValue)/afterQty:unitRate;
    DB.prepare('UPDATE items SET rate_paisa=?,rate=? WHERE id=?').run(newRate,newRate/100,item.id);
    const id=nextId('PUR','purchases'); DB.prepare('INSERT INTO purchases(id,supplier,item_id,qty,unit,rate,total) VALUES(?,?,?,?,?,?,?)').run(id,supplier,item.id,qty,item.unit,fromPaisa(unitRate),fromPaisa(addedValue));
    addMovement(item.id,qty,'Purchase receipt',id,`${supplier} · ${qty} ${item.unit} at ₹${fromPaisa(unitRate)}/${item.unit}`); return summary();
  });
}
function createOrder(b,user) {
  const customer=one('SELECT * FROM customers WHERE id=?',String(b.customerId||'')); const qty=Number(b.qty);
  if(!customer) throw Error('Choose a customer first.'); if(!Number.isInteger(qty)||qty<1) throw Error('Enter an order quantity of at least 1 packet.');
  const item=one("SELECT sell_price FROM items WHERE id='murukku'"); const price=customer.price||item.sell_price; const available=getStock('murukku').balance; const id=nextId('ORD','orders');
  const salesman=user.role==='salesman'?user.display_name:(String(b.salesman||'Sales team').trim()||'Sales team');
  DB.prepare('INSERT INTO orders(id,customer,state,qty,shortage,place,salesman,price) VALUES(?,?,?,?,?,?,?,?)').run(id,customer.name,'Submitted',qty,Math.max(0,qty-available),customer.state,salesman,price);
  return summary();
}
function createCustomer(b){
  const name=String(b.name||'').trim(),type=String(b.type||'Retailer'),state=String(b.state||'').trim(),price=Number(b.price||50);
  if(name.length<2||name.length>100||!state||state.length>60||!['Retailer','Distributor'].includes(type)||!Number.isFinite(price)||price<=0)throw Error('Enter a customer name, state, customer type, and a price greater than zero.');
  if(one('SELECT id FROM customers WHERE lower(name)=lower(?)',name))throw Error('That customer is already in the list.');
  const slug=name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'customer';
  const id=`${slug}-${String(one('SELECT COUNT(*) n FROM customers').n+1).padStart(3,'0')}`;
  DB.prepare('INSERT INTO customers(id,name,type,state,price) VALUES(?,?,?,?,?)').run(id,name,type,state,price);
  return id;
}
function approveOrder(id) {
  const o=one('SELECT * FROM orders WHERE id=?',id); if(!o) throw Error('Order not found.'); if(o.state!=='Submitted') throw Error('Only submitted orders can be approved.');
  const available=getStock('murukku').balance; if(available<o.qty) throw Error(`There are only ${available} packets in stock. This order needs ${o.qty}; short by ${o.qty-available}.`);
  DB.prepare("UPDATE orders SET state='Approved',shortage=0 WHERE id=?").run(id); return summary();
}
function dispatchOrder(id) {
  return inTransaction(()=>{
    const o=one('SELECT * FROM orders WHERE id=?',id); if(!o) throw Error('Order not found.'); if(o.state!=='Approved') throw Error('Approve the order before dispatching it.');
    const available=getStock('murukku').balance; if(available<o.qty) throw Error(`Stock changed: only ${available} packets remain.`);
    const taxable=toPaisa(o.qty*o.price), gst=Math.round(taxable*0.05), local=o.place==='Tamil Nadu';
    const cgst=local?Math.round(gst/2):0,sgst=local?gst-cgst:0,igst=local?0:gst,total=taxable+gst;
    const idInvoice=nextId('INV-2026','invoices');
    DB.prepare('INSERT INTO invoices(id,order_id,customer,taxable,cgst,sgst,igst,total,taxable_paisa,cgst_paisa,sgst_paisa,igst_paisa,total_paisa) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(idInvoice,id,o.customer,fromPaisa(taxable),fromPaisa(cgst),fromPaisa(sgst),fromPaisa(igst),fromPaisa(total),taxable,cgst,sgst,igst,total);
    addMovement('murukku',-o.qty,'Dispatch',idInvoice,`${o.customer} · ${o.qty} packets`);
    DB.prepare("UPDATE orders SET state='Dispatched' WHERE id=?").run(id); return summary();
  });
}
function recordPayment(b) {
  const invoice=one('SELECT * FROM invoices WHERE id=?',String(b.invoiceId||'')); const amount=toPaisa(b.amount);
  if(!invoice) throw Error('Choose an invoice.'); if(!Number.isInteger(amount)||amount<=0) throw Error('Enter a payment greater than zero.');
  const paid=one('SELECT COALESCE(SUM(amount_paisa),0) n FROM payments WHERE invoice_id=?',invoice.id).n;
  if(amount>invoice.total_paisa-paid) throw Error(`The open balance is ₹${fromPaisa(invoice.total_paisa-paid)}.`);
  DB.prepare('INSERT INTO payments(invoice_id,amount,amount_paisa) VALUES(?,?,?)').run(invoice.id,fromPaisa(amount),amount); return summary();
}
function recordProduction(b) {
  const productId=String(b.productId||'murukku'),product=one("SELECT yield_per_batch FROM items WHERE id=? AND category='Finished goods'",productId);
  if(!product)throw Error('Choose a finished product with a saved recipe.');
  const recipe=rows('SELECT input_item_id,qty_per_batch FROM bom_lines WHERE product_id=?',productId);
  if(!recipe.length)throw Error('Add recipe lines for this product before recording production.');
  const batches=Number(b.batches)||1,good=Number(b.good),damaged=Number(b.damaged||0),labour=toPaisa(b.labour||0),power=toPaisa(b.power||0),expected=batches*product.yield_per_batch;
  const inputs=recipe.map(line=>{const id=line.input_item_id,qty=id==='pouch'?good+damaged:Number(b[`use_${id}`]??b[id]??line.qty_per_batch*batches);return [id,qty];});
  const cartons=inputs.find(x=>x[0]==='carton')?.[1]||0;
  const flour=inputs.find(x=>x[0]==='flour')?.[1]||0,oil=inputs.find(x=>x[0]==='oil')?.[1]||0,spice=inputs.find(x=>x[0]==='spice')?.[1]||0;
  const expectedFor=id=>(recipe.find(x=>x.input_item_id===id)?.qty_per_batch||0)*batches;
  if(!Number.isInteger(batches)||batches<1||batches>20||!Number.isInteger(good)||good<1||!Number.isInteger(damaged)||damaged<0||inputs.some(([,qty])=>!Number.isFinite(qty)||qty<0)||labour<0||power<0) throw Error('Check the quantities and costs. Use whole packets and non-negative amounts.');
  return inTransaction(()=>{
    for(const [id,qty] of inputs){const s=getStock(id);if(!s||s.balance<qty)throw Error(`Not enough ${one('SELECT name FROM items WHERE id=?',id).name}: have ${s?.balance||0}, need ${qty}.`);}
    const id=nextId('PR','productions');
    for(const [itemId,qty] of inputs) if(qty>0)addMovement(itemId,-qty,'Production issue',id,itemId==='pouch'?`${good} used + ${damaged} damaged`:'Actual material issued');
    addMovement('murukku',good,'Production output',id,`${good} good packets; expected ${expected}`);
    const materialPaisa=inputs.reduce((sum,[itemId,qty])=>sum+Math.round(qty*one('SELECT rate_paisa FROM items WHERE id=?',itemId).rate_paisa),0),overheadPaisa=labour+power,total=materialPaisa+overheadPaisa,cost=fromPaisa(total)/good;
    DB.prepare(`INSERT INTO productions(product_id,expected,actual,oil_expected,oil_actual,material_cost,overhead,cost_per_packet,flour_actual,spice_actual,pouches_damaged,cartons_used,labour_cost,power_cost,flour_expected,spice_expected,pouches_expected,cartons_expected)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(productId,expected,good,expectedFor('oil'),oil,fromPaisa(materialPaisa),fromPaisa(overheadPaisa),cost,flour,spice,damaged,cartons,fromPaisa(labour),fromPaisa(power),expectedFor('flour'),expectedFor('spice'),expectedFor('pouch'),expectedFor('carton'));
    return summary();
  });
}
function updateBom(b){
  const productId=String(b.productId||'murukku'),yieldPerBatch=Number(b.yield_per_batch);
  const product=one("SELECT id FROM items WHERE id=? AND category='Finished goods'",productId);if(!product)throw Error('Choose a finished product.');
  if(!Number.isInteger(yieldPerBatch)||yieldPerBatch<1||yieldPerBatch>100000)throw Error('Expected packets per batch must be a whole number greater than zero.');
  const recipe=rows('SELECT input_item_id FROM bom_lines WHERE product_id=?',productId);if(!recipe.length)throw Error('This product does not have a recipe yet.');
  const quantities=recipe.map(line=>[line.input_item_id,Number(b[`bom_${line.input_item_id}`])]);
  if(quantities.some(([,qty])=>!Number.isFinite(qty)||qty<=0))throw Error('Enter a recipe quantity greater than zero for each ingredient and packaging item.');
  return inTransaction(()=>{DB.prepare('UPDATE items SET yield_per_batch=? WHERE id=?').run(yieldPerBatch,productId);for(const [itemId,qty] of quantities)DB.prepare('UPDATE bom_lines SET qty_per_batch=? WHERE product_id=? AND input_item_id=?').run(qty,productId,itemId);return summary();});
}
function benchmark() {
  return inTransaction(()=>{
    reset();
    DB.prepare("UPDATE items SET yield_per_batch=200 WHERE id='murukku'").run();
    for(const [itemId,qty] of [['flour',40],['oil',10],['spice',1.2],['pouch',200],['carton',10]])
      DB.prepare('UPDATE bom_lines SET qty_per_batch=? WHERE product_id=? AND input_item_id=?').run(qty,'murukku',itemId);
    DB.prepare("UPDATE items SET rate=43.125,rate_paisa=4312.5 WHERE id='flour'").run();
    DB.prepare('INSERT INTO purchases(id,supplier,item_id,qty,unit,rate,total) VALUES(?,?,?,?,?,?,?)').run('PUR-001','Local flour supplier','flour',60,'kg',45,2700);
    addMovement('flour',60,'Purchase receipt','PUR-001','60 kg at ₹45/kg');
    const move=DB.prepare('INSERT INTO movements(item_id,qty,unit,kind,source,note) VALUES(?,?,?,?,?,?)');
    move.run('flour',-40,'kg','Production issue','PR-001','BOM planned 40 kg; actual 40 kg'); move.run('oil',-10.5,'L','Production issue','PR-001','BOM 10 L; actual 10.5 L');
    move.run('spice',-1.2,'kg','Production issue','PR-001','BOM planned 1.2 kg'); move.run('pouch',-194,'piece','Production issue','PR-001','188 used + 6 damaged');
    move.run('carton',-9,'piece','Production issue','PR-001','Actual cartons used'); move.run('murukku',188,'packet','Production output','PR-001','188 good packets; expected 200');
    const material=fromPaisa(40*4312.5+10.5*14000+1.2*20000+194*250+9*1500),overhead=1800,cost=(material+overhead)/188;
    DB.prepare('INSERT INTO productions(product_id,expected,actual,oil_expected,oil_actual,material_cost,overhead,cost_per_packet,flour_actual,spice_actual,pouches_damaged,cartons_used,labour_cost,power_cost) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run('murukku',200,188,10,10.5,material,overhead,cost,40,1.2,6,9,1200,600);
    DB.prepare('INSERT INTO orders(id,customer,state,qty,shortage,place,salesman,price) VALUES(?,?,?,?,?,?,?,?)').run('ORD-0001','Retailer A','Dispatched',150,0,'Tamil Nadu','Salesman A',50);
    DB.prepare('INSERT INTO invoices(id,order_id,customer,taxable,cgst,sgst,igst,total,taxable_paisa,cgst_paisa,sgst_paisa,igst_paisa,total_paisa) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').run('INV-2026-0001','ORD-0001','Retailer A',7500,187.5,187.5,0,7875,750000,18750,18750,0,787500);
    move.run('murukku',-150,'packet','Dispatch','INV-2026-0001','Retailer A dispatch');
    DB.prepare('INSERT INTO orders(id,customer,state,qty,shortage,place,salesman,price) VALUES(?,?,?,?,?,?,?,?)').run('ORD-0002','Distributor B','Stock shortage',120,32,'Karnataka','Salesman B',50);
    DB.prepare('INSERT INTO payments(invoice_id,amount,amount_paisa) VALUES(?,?,?)').run('INV-2026-0001',4000,400000); return summary();
  });
}
function csvCell(value){const s=String(value??'');return `"${s.replaceAll('"','""')}"`;}
function exportCsv(type,user){let head,data;if(type==='ledger'){head=['Date','Item','Movement','Quantity','Unit','Source','Note'];data=summary(user).ledger.map(x=>[x.at,x.name,x.kind,x.qty,x.unit,x.source,x.note]);}
  else if(type==='sales'){head=['Invoice','Order','Customer','Taxable','CGST','SGST','IGST','Total'];data=summary(user).invoices.map(x=>[x.id,x.order_id,x.customer,x.taxable,x.cgst,x.sgst,x.igst,x.total]);}
  else if(type==='stock'){head=['Item','Category','Balance','Unit','Rate'];data=summary(user).stock.map(x=>[x.name,x.category,x.balance,x.unit,x.rate]);}
  else if(type==='production'){head=['Product','Expected','Actual','Flour used','Oil used','Spice used','Damaged pouches','Cartons','Materials','Labour','Power/gas','Cost per packet'];data=rows('SELECT product_id,expected,actual,flour_actual,oil_actual,spice_actual,pouches_damaged,cartons_used,material_cost,labour_cost,power_cost,cost_per_packet FROM productions');}
  else if(type==='purchases'){head=['Purchase','Supplier','Item','Qty','Unit','Rate','Total','Date'];data=summary(user).purchases.map(p=>[p.id,p.supplier,p.item_id,p.qty,p.unit,p.rate,p.total,p.at]);}
  else if(type==='audit'){head=['Date','Actor','Role','Action','Document type','Document','Details'];data=summary(user).auditLog.map(a=>[a.at,a.actor,a.role,a.action,a.entity,a.entity_id,a.detail]);} else return null;
  return [head,...data].map(r=>r.map(csvCell).join(',')).join('\r\n');}

async function readJson(req){let text='';for await(const chunk of req){text+=chunk;if(text.length>100000)throw Error('That form is too large.');}return text?JSON.parse(text):{};}
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json'};
const server=http.createServer(async(req,res)=>{
  const send=(status,data,type='application/json; charset=utf-8')=>{res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store'});res.end(type.startsWith('application/json')?JSON.stringify(data):data);};
  try{
    if(req.method==='GET'&&req.url==='/api/me')return send(200,{user:publicUser(userFromRequest(req))});
    if(req.method==='POST'&&req.url==='/api/login'){
      const b=await readJson(req),account=one('SELECT * FROM users WHERE username=?',String(b.username||''));
      if(!account)return send(401,{error:'I don’t recognize that demo username.'});
      const actual=crypto.scryptSync(String(b.password||''),account.salt,64),expected=Buffer.from(account.password_hash,'hex');
      if(!crypto.timingSafeEqual(actual,expected))return send(401,{error:'That password did not match. The demo password is shown on this screen.'});
      const token=crypto.randomBytes(32).toString('hex'),user={username:account.username,display_name:account.display_name,role:account.role};sessions.set(token,user);
      res.setHeader('Set-Cookie',`batchwise_session=${token}; HttpOnly; SameSite=Strict; Path=/`);return send(200,{user:publicUser(user)});
    }
    if(req.method==='POST'&&req.url==='/api/logout'){
      const userCookie=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('batchwise_session='));if(userCookie)sessions.delete(userCookie.slice('batchwise_session='.length));
      res.setHeader('Set-Cookie','batchwise_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');return send(200,{ok:true});
    }
    const user=userFromRequest(req);
    if(req.url.startsWith('/api/')&&!user)return send(401,{error:'Please sign in to Batchwise first.'});
    if(req.method==='GET'&&req.url==='/api/state')return send(200,summary(user));
    if(req.method==='GET'&&req.url.startsWith('/api/export?')){
      const type=new URL(req.url,'http://localhost').searchParams.get('type');
      const reportRoles={sales:['admin','salesman','accountant','owner'],stock:['admin','salesman','production','accountant','owner'],ledger:['admin','production','accountant','owner'],production:['admin','production','accountant','owner'],purchases:['admin','production','accountant','owner'],audit:['admin','accountant','owner']};
      if(!reportRoles[type])return send(400,{error:'Unknown report.'});if(!reportRoles[type].includes(user.role))return send(403,{error:'Your role does not have access to this report.'});
      const csv=exportCsv(type,user);res.writeHead(200,{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':`attachment; filename="${type}-report.csv"`});return res.end(csv);
    }
    if(req.method==='POST'&&req.url.startsWith('/api/')){
      const b=await readJson(req),role=user.role;
      if(req.url==='/api/benchmark'){if(role!=='admin')return send(403,{error:'Only the factory admin can load the sample journey.'});benchmark();logAction(user,'Loaded sample journey','Benchmark','BENCHMARK','Reset and populated the internship example.');return send(200,summary(user));}
      if(req.url==='/api/reset'){if(role!=='admin')return send(403,{error:'Only the factory admin can reset the demo.'});reset();logAction(user,'Reset demo data','Benchmark','RESET','Restored opening balances and cleared demo transactions.');return send(200,summary(user));}
      if(req.url==='/api/purchases'){if(!['admin','production'].includes(role))return send(403,{error:'Purchases are available to the factory and production teams.'});recordPurchase(b);const ref=one('SELECT id FROM purchases ORDER BY rowid DESC LIMIT 1').id;logAction(user,'Received purchase','Purchase',ref,`${b.qty} units from ${b.supplier}`);return send(200,summary(user));}
      if(req.url==='/api/orders'){if(!['admin','salesman'].includes(role))return send(403,{error:'Order entry is available to sales and factory admin.'});createOrder(b,user);const ref=one('SELECT id FROM orders ORDER BY rowid DESC LIMIT 1').id;logAction(user,'Submitted order','Order',ref,`${b.qty} packets for ${one('SELECT customer FROM orders WHERE id=?',ref).customer}`);return send(200,summary(user));}
      if(req.url==='/api/customers'){if(role!=='admin')return send(403,{error:'Only the factory admin can add a customer.'});const ref=createCustomer(b);logAction(user,'Added customer','Customer',ref,String(b.name||''));return send(200,summary(user));}
      if(req.url==='/api/bom'){if(role!=='admin')return send(403,{error:'Only the factory admin can change the recipe.'});updateBom(b);logAction(user,'Updated batch recipe','BOM',String(b.productId||'murukku'),`Expected yield: ${b.yield_per_batch} packets.`);return send(200,summary(user));}
      if(req.url==='/api/payments'){if(role!=='admin')return send(403,{error:'Only the factory admin can record customer payments.'});recordPayment(b);const ref=one('SELECT id FROM invoices WHERE id=?',String(b.invoiceId||''))?.id;logAction(user,'Recorded payment','Invoice',ref,`Received ₹${b.amount}`);return send(200,summary(user));}
      if(req.url==='/api/production'){if(!['admin','production'].includes(role))return send(403,{error:'Production runs are available to the production team and factory admin.'});recordProduction(b);const ref=String(one('SELECT id FROM productions ORDER BY id DESC LIMIT 1').id);logAction(user,'Saved production run','Production',`PR-${ref}`,`${b.good} good packets recorded.`);return send(200,summary(user));}
      const match=req.url.match(/^\/api\/orders\/([^/]+)\/(approve|dispatch)$/);if(match){if(role!=='admin')return send(403,{error:'Only the factory admin can approve and dispatch orders.'});const ref=decodeURIComponent(match[1]);if(match[2]==='approve'){approveOrder(ref);logAction(user,'Approved order','Order',ref,'Stock was checked before approval.');}else{dispatchOrder(ref);const invoice=one('SELECT id FROM invoices WHERE order_id=?',ref).id;logAction(user,'Created invoice and dispatched order','Invoice',invoice,`Dispatched order ${ref}.`);}return send(200,summary(user));}
      return send(404,{error:'That action was not found.'});}
    const requestPath=decodeURIComponent(new URL(req.url,'http://localhost').pathname);const p=path.resolve(ROOT,`.${requestPath==='/'?'/index.html':requestPath}`);
    if(!p.startsWith(ROOT+path.sep)||!fs.existsSync(p)||fs.statSync(p).isDirectory())return send(404,{error:'Not found'});send(200,fs.readFileSync(p),mime[path.extname(p)]||'application/octet-stream');
  }catch(e){const conflict=/There are only|Not enough|Stock changed|only \d+ packets/i.test(e.message);send(conflict?409:400,{error:e.message||'Something went wrong.'});}
});
const port=Number(process.env.PORT||4173);server.on('error',e=>{
  if(e.code==='EADDRINUSE') console.error(`Batchwise is already running at http://localhost:${port}. Open that address, or stop the other server with Ctrl+C before starting another one.`);
  else console.error(`Could not start the app server: ${e.message}`);
  process.exitCode=1;
});
server.listen(port,'127.0.0.1',()=>console.log(`Order-to-Audit demo ready at http://localhost:${port}`));
