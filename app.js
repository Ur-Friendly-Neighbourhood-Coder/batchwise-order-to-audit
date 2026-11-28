const $ = selector => document.querySelector(selector);
const money = value => '₹' + Number(value || 0).toLocaleString('en-IN', {minimumFractionDigits: 0, maximumFractionDigits: 2});
const safe = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
let state = null;
let activePage = 'overview';
let toastTimer;

function toast(message, bad = false) {
  const box = $('#toast'); box.textContent = message; box.classList.toggle('bad', bad); box.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => box.classList.remove('show'), 4200);
}
async function api(url, method = 'GET', data) {
  const response = await fetch(url, {method, headers: data ? {'Content-Type':'application/json'} : {}, body: data ? JSON.stringify(data) : undefined});
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `Request failed (${response.status}).`);
  return result;
}
async function refresh() {
  try {
    const me=await api('/api/me'); if(!me.user){$('#app-shell').hidden=true;$('#login-screen').hidden=false;return;}
    $('#login-screen').hidden=true;$('#app-shell').hidden=false;
    const data=await api('/api/state'); render(data); applyRole(data.user);
  } catch (e) { toast(`I couldn't load the factory data: ${e.message}`, true); }
}
function table(headings, data) {
  return `<div class="detail-table-wrap"><table class="detail-table"><thead><tr>${headings.map(h=>`<th>${safe(h)}</th>`).join('')}</tr></thead><tbody>${data.length?data.map(row=>`<tr>${row.map(v=>`<td>${safe(v??'')}</td>`).join('')}</tr>`).join(''):`<tr><td class="muted-cell" colspan="${headings.length}">Nothing here yet. Add a record above and it will appear here.</td></tr>`}</tbody></table></div>`;
}
function render(data) {
  state = data;
  const finished = data.stock.find(i=>i.id==='murukku')?.balance ?? 0;
  const taxable = data.invoices.reduce((sum,i)=>sum+i.taxable,0);
  $('#finished').innerHTML = `${finished} <small>packets</small>`;
  $('#sales').textContent = money(taxable); $('#outstanding').textContent = money(data.outstanding);
  const latest = data.production;
  $('#variance').textContent = latest ? `${Math.round((latest.actual/latest.expected-1)*100)}%` : '—';
  $('#variance-note').textContent = latest ? 'Latest run · yield vs plan' : 'No production runs yet';
  $('#stock').innerHTML = '<div class="stock-row heading"><span>ITEM</span><span>KIND</span><span style="text-align:right">ON HAND</span><span style="text-align:right">UNIT</span></div>' + data.stock.map(i=>`<div class="stock-row"><span class="name">${safe(i.name)}</span><span class="category">${safe(i.category)}</span><span class="qty">${Number(i.balance).toLocaleString('en-IN')}</span><span class="unit">${safe(i.unit)}</span></div>`).join('');
  if (latest) {
    const yieldVar = (latest.actual/latest.expected-1)*100, oilVar=(latest.oil_actual/latest.oil_expected-1)*100;
    $('#run-status').className='status-pill warn'; $('#run-status').textContent='VARIANCE CHECK';
    $('#production-card').className=''; $('#production-card').innerHTML=`<div class="production-data"><div class="prod-stat"><span>Expected output</span><strong>${latest.expected} <small>packets</small></strong></div><div class="prod-stat"><span>Good packets made</span><strong>${latest.actual} <small>packets</small></strong></div><div class="prod-stat"><span>Cost per packet</span><strong>${money(latest.cost_per_packet)}</strong></div><div class="prod-stat"><span>Run cost incl. overhead</span><strong>${money(latest.material_cost+latest.overhead)}</strong></div></div><div class="variance-bar"><span>Yield <b>${yieldVar.toFixed(1)}% · ${Math.abs(yieldVar)>3?'check':'within range'}</b></span><span>Oil <b>+${oilVar.toFixed(1)}% · ${Math.abs(oilVar)>3?'check':'within range'}</b></span></div>`;
  } else { $('#run-status').className='status-pill'; $('#run-status').textContent='READY'; $('#production-card').className='empty'; $('#production-card').innerHTML='<div class="empty-icon">⚙</div><b>Your production runs will show here</b><span>Record a run to see yield, material use and cost per packet.</span>'; }
  $('#orders').innerHTML = data.orders.length ? data.orders.slice(-4).reverse().map(o=>`<div class="order-item"><b>${safe(o.customer)} <span>· ${o.qty} packets</span></b><span>${safe(o.id)} · ${safe(o.place)}</span><span class="order-status ${o.shortage?'short':''}">${safe(o.state)}${o.shortage?` · short ${o.shortage}`:''}</span></div>`).join('') : '<div class="empty-small">No orders yet. New orders will appear here.</div>';
  $('#audit').innerHTML = [['Taxable sales',money(taxable)],['GST collected on invoices',money(data.invoices.reduce((s,i)=>s+i.cgst+i.sgst+i.igst,0))],['Payments received',money(data.paid)],['Still to collect',money(data.outstanding)]].map(x=>`<div class="audit-row"><span>${x[0]}</span><b>${x[1]}</b></div>`).join('');
  if (activePage !== 'overview') showPage(activePage);
}
function field(label, name, value, attrs = '') { return `<label>${label}<input name="${name}" value="${safe(value)}" ${attrs} required></label>`; }
function formBox(title, help, content, submitText, endpoint = '') { return `<article class="card form-card"><div class="card-head"><div><h2>${title}</h2><p>${help}</p></div></div><form class="data-form" ${endpoint?`data-endpoint="${endpoint}"`:''}>${content}<div class="form-actions"><button class="btn primary" type="submit">${submitText}</button></div></form></article>`; }
function stockOptions(filter) { return state.stock.filter(i=>filter.includes(i.category)).map(i=>`<option value="${i.id}">${safe(i.name)} · ${Number(i.balance)} ${safe(i.unit)} on hand</option>`).join(''); }
function showProduction() {
  const runs=state.productionRuns||[];
  const canWrite=['admin','production'].includes(state.user?.role);
  const latest=state.production;
  const product=state.products.find(p=>p.id==='murukku')||{id:'murukku',name:'Murukku 200 g',yield_per_batch:200};
  const recipe=state.bom.filter(line=>line.product_id===product.id);
  const varianceRows=latest?[
    ['Good packets',latest.expected,latest.actual,'packets'],
    ['Flour',latest.flour_expected??latest.expected/200*40,latest.flour_actual,'kg'],
    ['Cooking oil',latest.oil_expected,latest.oil_actual,'L'],
    ['Spice mix',latest.spice_expected??latest.expected/200*1.2,latest.spice_actual,'kg'],
    ['Pouches used',latest.pouches_expected??latest.expected,latest.actual+latest.pouches_damaged,'pieces'],
    ['Cartons used',latest.cartons_expected??latest.expected/20,latest.cartons_used,'pieces']
  ].map(([name,expected,actual,unit])=>{const variance=expected?((actual/expected)-1)*100:0;return [name,`${expected} ${unit}`,`${actual} ${unit}`,`${variance>0?'+':''}${variance.toFixed(1)}%`,Math.abs(variance)>3?'Review':'Within 3%'];}):[];
  const recipeForm=state.user?.role==='admin'?formBox('Murukku 200 g recipe','Standard input for one batch. Change it when the approved recipe changes.',
    `<div class="form-grid">${field('Good packets per batch','yield_per_batch',product.yield_per_batch,'type="number" min="1" step="1"')}${recipe.map(line=>field(`${safe(line.item_name)} per batch (${safe(line.unit)})`,`bom_${line.input_item_id}`,line.qty_per_batch,'type="number" min="0.001" step="0.1"')).join('')}</div><p class="form-hint">This recipe is used to calculate expected material consumption and yield for new runs.</p>`, 'Save recipe', '/api/bom'):'';
  const actualFields=recipe.filter(line=>line.input_item_id!=='pouch').map(line=>field(`Actual ${line.item_name} used (${line.unit})`,`use_${line.input_item_id}`,line.qty_per_batch,'type="number" min="0" step="0.1"')).join('');
  const productionForm=canWrite?formBox('Record today’s production','Enter what the team actually used and how many good packets came off the line.',
    `<div class="form-grid">${field('Batches','batches','1','type="number" min="1" max="20" step="1"')}${field('Good packets made','good',product.yield_per_batch,'type="number" min="1" step="1"')}${actualFields}${field('Damaged pouches','damaged','0','type="number" min="0" step="1"')}${field('Labour cost (₹)','labour','0','type="number" min="0" step="0.01"')}${field('Gas and power (₹)','power','0','type="number" min="0" step="0.01"')}</div><p class="form-hint">Pouches issued are counted as good packets plus damaged pouches. Stock is checked before the run is saved; variances above 3% are flagged for review.</p>`, 'Save production run'):'<article class="card"><h2>Production runs</h2><p class="panel-note">This is a read-only view for your role.</p></article>';
  const body=recipeForm+productionForm;
  const history=table(['Run','Expected','Good output','Flour','Oil','Spice','Damaged pouches','Cartons','Materials','Labour','Power/gas','Cost / packet'],runs.map(r=>[`PR-${String(r.id).padStart(4,'0')}`,r.expected,r.actual,`${r.flour_actual} kg`,`${r.oil_actual} L`,`${r.spice_actual} kg`,r.pouches_damaged,r.cartons_used,money(r.material_cost),money(r.labour_cost),money(r.power_cost),money(r.cost_per_packet)]));
  $('#detail-view').innerHTML=body+(recipe.length?`<article class="card"><div class="card-head"><div><h2>Current recipe</h2><p>${product.yield_per_batch} good packets expected per batch</p></div></div>${table(['Input','Quantity per batch','Unit'],recipe.map(x=>[x.item_name,x.qty_per_batch,x.unit]))}</article>`:'')+(latest?`<article class="card"><div class="card-head"><div><h2>Plan compared with actual</h2><p>Look into any row marked Review; recipe tolerance is 3%.</p></div></div>${table(['Measure','Expected','Actual','Variance','Check'],varianceRows)}</article>`:'')+`<article class="card"><div class="card-head"><div><h2>Recent production</h2><p>Actual quantities and run cost</p></div><a class="text-button" href="/api/export?type=production">Download CSV ↓</a></div>${history}</article>`;
}
function showSales() {
  const role=state.user?.role,canOrder=['admin','salesman'].includes(role),isAdmin=role==='admin';
  const customerOptions=state.customers.map(c=>`<option value="${c.id}">${safe(c.name)} · ${safe(c.state)}</option>`).join('');
  const orderCards=state.orders.slice().reverse().map(o=>`<div class="order-row"><div><b>${safe(o.customer)}</b><small>${safe(o.id)} · ${safe(o.salesman)} · ${o.qty} packets · ${safe(o.place)}</small></div><span class="order-status ${o.shortage?'short':''}">${safe(o.state)}${o.shortage?` · short ${o.shortage}`:''}</span><div class="row-actions">${isAdmin&&o.state==='Submitted'?(o.shortage?'<span class="inline-help">Make stock first</span>':`<button class="btn tiny" data-action="approve" data-id="${safe(o.id)}">Approve</button>`):''}${isAdmin&&o.state==='Approved'?`<button class="btn tiny primary" data-action="dispatch" data-id="${safe(o.id)}">Invoice & dispatch</button>`:''}</div></div>`).join('') || '<div class="empty-small">No orders yet. Place the first sample order above.</div>';
  const unpaid=state.invoices.filter(i=>i.outstanding>0); const invoiceOptions=unpaid.map(i=>`<option value="${safe(i.id)}">${safe(i.id)} · ${safe(i.customer)} · ${money(i.outstanding)} due</option>`).join('');
  const invoices=table(['Invoice','Customer','Taxable','CGST','SGST','IGST','Total','Paid','Balance'],state.invoices.map(i=>[i.id,i.customer,money(i.taxable),money(i.cgst),money(i.sgst),money(i.igst),money(i.total),money(i.paid),money(i.outstanding)]));
  const printLinks=state.invoices.map(i=>`<button class="btn tiny" data-action="print" data-id="${safe(i.id)}">Print / save PDF · ${safe(i.id)}</button>`).join(' ');
  const orderForm=canOrder?formBox('Take a new order','Choose a customer and packet quantity. The factory will see it straight away.',`<div class="form-grid"><label>Customer<select name="customerId">${customerOptions}</select></label>${role==='admin'?field('Taken by','salesman','Salesman A'):''}${field('Packets requested','qty','150','type="number" min="1" step="1"')}</div><p class="form-hint">Price comes from the customer price list. If stock is short, the factory needs to make more before approving.</p>`,'Send order to factory'):'';
  const paymentForm=isAdmin?formBox('Record a customer payment','Choose an open invoice and enter the amount received.',`<label>Invoice<select name="invoiceId" ${invoiceOptions?'':'disabled'}>${invoiceOptions||'<option>No unpaid invoices</option>'}</select></label>${field('Amount received (₹)','amount','4000','type="number" min="0.01" step="0.01"')}`,'Save payment'):'';
  const customerForm=isAdmin?formBox('Add a customer','Set the delivery state and standard packet price.',`<div class="form-grid">${field('Customer name','name','','') }<label>Customer type<select name="type"><option>Retailer</option><option>Distributor</option></select></label><label>State<select name="state"><option>Tamil Nadu</option><option>Karnataka</option><option>Kerala</option><option>Andhra Pradesh</option><option>Other</option></select></label>${field('Price per packet (₹)','price','50','type="number" min="0.01" step="0.01"')}</div>`,'Add customer','/api/customers'):'';
  $('#detail-view').innerHTML=`<div class="grid two">${orderForm}${paymentForm}${customerForm}</div><article class="card"><div class="card-head"><div><h2>${isAdmin?'Orders waiting for the factory':'Your orders'}</h2><p>${isAdmin?'Approve covered orders, then create their invoice and record dispatch.':'Keep an eye on each order’s progress.'}</p></div><a class="text-button" href="/api/export?type=sales">Download sales CSV ↓</a></div>${orderCards}</article><article class="card"><div class="card-head"><div><h2>Invoices and balances</h2><p>Local GST is split into CGST and SGST; other-state supply uses IGST.</p></div></div>${invoices}<div class="invoice-print-actions">${printLinks}</div></article>`;
}
function showInventory() {
  const canWrite=['admin','production'].includes(state.user?.role);
  const balances=table(['Item','Type','On hand','Unit','Average purchase rate'],state.stock.map(i=>[i.name,i.category,Number(i.balance).toLocaleString('en-IN'),i.unit,money(i.rate)]));
  const purchases=table(['Purchase','Supplier','Item','Qty','Rate','Total'],state.purchases.slice().reverse().map(p=>[p.id,p.supplier,p.item_id,`${p.qty} ${p.unit}`,money(p.rate),money(p.total)]));
  const purchaseForm=canWrite?formBox('Add a stock purchase','Record a delivery once. Its quantity will be added to the stock ledger.',`<div class="form-grid"><label>What arrived<select name="itemId">${stockOptions(['Raw material','Packaging'])}</select></label>${field('Supplier','supplier','Local supplier')}${field('Quantity received','qty','60','type="number" min="0.01" step="0.1"')}${field('Rate per unit (₹)','rate','45','type="number" min="0.01" step="0.01"')}</div><p class="form-hint">Purchase rates update the weighted average used to estimate production cost.</p>`,'Save purchase'):'<article class="card"><p class="panel-note">You have read-only access to inventory.</p></article>';
  $('#detail-view').innerHTML=`${purchaseForm}<article class="card"><div class="card-head"><div><h2>What’s in stock</h2><p>Opening balances plus every receipt, issue and dispatch</p></div><a class="text-button" href="/api/export?type=stock">Download stock CSV ↓</a></div>${balances}<h3 class="subhead">Recent purchases</h3>${purchases}</article><article class="card"><div class="card-head"><div><h2>Stock movement ledger</h2><p>Each change points back to its purchase, run or invoice.</p></div><a class="text-button" href="/api/export?type=ledger">Download ledger CSV ↓</a></div>${table(['Date','Item','Movement','Qty','Unit','Source','Details'],state.ledger.slice().reverse().map(m=>[m.at||'Opening stock',m.name,m.kind,m.qty,m.unit,m.source,m.note]))}</article>`;
}
function showReports() {
  const links=[['sales','Sales register'],['purchases','Purchase register'],['stock','Stock summary'],['ledger','Stock movement ledger'],['production','Production, variance and costing'],['audit','Activity and audit trail']];
  $('#detail-view').innerHTML=`<article class="card"><div class="card-head"><div><h2>Reports for your accountant</h2><p>Choose a CSV file to open in Excel. These are the demo’s full-to-date reports.</p></div></div><div class="report-links">${links.map(([type,title])=>`<a class="report-link" href="/api/export?type=${type}"><span><b>${title}</b><small>Download CSV</small></span><strong>↓</strong></a>`).join('')}</div><h3 class="subhead">GST summary</h3>${table(['Invoice','Customer','State','Taxable','CGST','SGST','IGST','Total'],state.invoices.map(i=>[i.id,i.customer,state.orders.find(o=>o.id===i.order_id)?.place||'',money(i.taxable),money(i.cgst),money(i.sgst),money(i.igst),money(i.total)]))}<h3 class="subhead">Who did what</h3>${table(['When','Person','Role','Action','Document','Details'],(state.auditLog||[]).map(a=>[a.at,a.actor,a.role,a.action,a.entity_id,a.detail]))}<p class="panel-note">This local summary is for the internship demo. It is not a filed GST return; date-filtered and PDF audit reports remain to be added.</p></article>`;
}
function showPage(page) {
  if (!state) return;
  if (page==='production') showProduction(); else if (page==='sales') showSales(); else if (page==='inventory') showInventory(); else if (page==='reports') showReports();
  $('#detail-view').hidden=false;
}
const pages={overview:['Overview','A quick look at your factory.'],production:['Production','Let’s record what the team made today.'],sales:['Sales & orders','Take an order, then let the factory review it.'],inventory:['Inventory ledger','See what arrived, what was used and what remains.'],reports:['Reports','Clear numbers ready to share with your accountant.']};
function applyRole(user) {
  const permissions={admin:['overview','production','sales','inventory','reports'],salesman:['overview','sales'],production:['overview','production','inventory'],accountant:['overview','inventory','reports'],owner:['overview','reports']};
  const allowed=permissions[user.role]||['overview'];
  document.querySelectorAll('[data-view]').forEach(button=>button.hidden=!allowed.includes(button.dataset.view));
  document.querySelectorAll('[data-jump]').forEach(button=>button.hidden=!allowed.includes(button.dataset.jump));
  $('#run').hidden=user.role!=='admin';$('#reset').hidden=user.role!=='admin';
  $('#user-name').textContent=user.name;$('#user-role').textContent=({admin:'Factory admin',salesman:'Salesman',production:'Production supervisor',accountant:'Accountant · read only',owner:'Owner · overview'})[user.role];
  const initials=user.name.split(/\s+/).map(w=>w[0]).slice(0,2).join('').toUpperCase();$('#user-avatar').textContent=initials;$('.avatar.small').textContent=initials;
  if(activePage==='overview'){const hour=new Date().getHours(),greeting=hour<12?'Good morning':hour<17?'Good afternoon':'Good evening';$('#title').innerHTML=`${greeting}, ${safe(user.name)} <span>✳</span>`;}
}
function navigate(page) {
  activePage=page; $('#dashboard-view').hidden=page!=='overview'; $('#detail-view').hidden=page==='overview';
  document.querySelectorAll('[data-view]').forEach(button=>button.classList.toggle('active',button.dataset.view===page));
  $('#crumb').textContent=pages[page][0]; $('#title').innerHTML=(page==='overview'?'Good morning, Ravi':pages[page][0])+' <span>✳</span>'; $('#subtitle').textContent=pages[page][1]; if(page!=='overview')showPage(page);
}
document.querySelectorAll('[data-view],[data-jump]').forEach(button=>button.addEventListener('click',()=>navigate(button.dataset.view||button.dataset.jump)));
document.body.addEventListener('submit',async event=>{
  const form=event.target.closest('.data-form'); if(!form)return; event.preventDefault(); const data=Object.fromEntries(new FormData(form).entries());
  const endpoint=form.dataset.endpoint||(activePage==='production'?'/api/production':activePage==='inventory'?'/api/purchases':form.elements.customerId?'/api/orders':'/api/payments');
  try { await api(endpoint,'POST',data); await refresh(); toast(endpoint==='/api/bom'?'Recipe saved. New production runs will use it.':endpoint==='/api/customers'?'Customer added to your list.':activePage==='production'?'Production saved and stock updated.':activePage==='inventory'?'Purchase saved and stock updated.':form.elements.customerId?'Order sent to the factory.':'Payment saved.'); }
  catch(error){toast(error.message,true);}
});
document.body.addEventListener('click',async event=>{
  const button=event.target.closest('[data-action]'); if(!button)return;
  if(button.dataset.action==='print'){printInvoice(button.dataset.id);return;}
  button.disabled=true;
  try { await api(`/api/orders/${encodeURIComponent(button.dataset.id)}/${button.dataset.action}`,'POST',{}); await refresh(); toast(button.dataset.action==='approve'?'Order approved.':'Invoice created and dispatch recorded.'); }
  catch(error){toast(error.message,true);button.disabled=false;}
});
function printInvoice(id){
  const invoice=state.invoices.find(i=>i.id===id),order=state.orders.find(o=>o.id===invoice?.order_id);if(!invoice)return;
  const popup=window.open('','_blank');if(!popup){toast('Allow pop-ups for this local page to print the invoice.',true);return;}
  popup.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${safe(invoice.id)} · Invoice</title><style>body{font:14px Arial,sans-serif;color:#202522;margin:40px auto;max-width:780px;padding:0 28px}.top{display:flex;justify-content:space-between;border-bottom:2px solid #176b48;padding-bottom:20px}h1{font-size:24px;color:#176b48;margin:0 0 6px}.muted{color:#707973;font-size:12px}.box{background:#f6f8f6;padding:16px;margin:20px 0}.row{display:flex;justify-content:space-between;padding:9px 0;border-bottom:1px solid #e7ebe7}.total{font-weight:bold;font-size:18px}.notice{background:#fff7e8;padding:12px;font-size:11px;color:#825e20;margin-top:20px}@media print{button{display:none}body{margin:0 auto}}</style></head><body><button onclick="window.print()">Print / Save as PDF</button><div class="top"><div><h1>Southern Snacks Co.</h1><div class="muted">Tamil Nadu · Internship demo business</div></div><div><b>TAX INVOICE</b><br>${safe(invoice.id)}<br><span class="muted">GSTIN: DEMO ONLY · HSN: DEMO</span></div></div><div class="box"><b>Bill to:</b> ${safe(invoice.customer)}<br><span class="muted">Place of supply: ${safe(order?.place||'')}</span><br><span class="muted">Order: ${safe(invoice.order_id)}</span></div><div class="row"><b>Murukku 200 g · ${order?.qty||0} packets × ₹${safe(order?.price||50)}</b><b>${money(invoice.taxable)}</b></div><div class="row"><span>Taxable value</span><span>${money(invoice.taxable)}</span></div>${invoice.cgst?`<div class="row"><span>CGST</span><span>${money(invoice.cgst)}</span></div>`:''}${invoice.sgst?`<div class="row"><span>SGST</span><span>${money(invoice.sgst)}</span></div>`:''}${invoice.igst?`<div class="row"><span>IGST</span><span>${money(invoice.igst)}</span></div>`:''}<div class="row total"><span>Total due</span><span>${money(invoice.total)}</span></div><div class="notice">Demo invoice for the internship prototype only. GSTIN and HSN above are placeholders; do not use for actual tax filing.</div><p class="muted">Thank you for your order.</p></body></html>`);
  popup.document.close();
}
$('#login-form').addEventListener('submit',async event=>{
  event.preventDefault();const form=event.currentTarget;$('#login-error').textContent='';
  try{await api('/api/login','POST',Object.fromEntries(new FormData(form).entries()));await refresh();navigate('overview');}
  catch(error){$('#login-error').textContent=error.message;}
});
$('#logout').addEventListener('click',async()=>{try{await api('/api/logout','POST',{});}catch{}state=null;$('#app-shell').hidden=true;$('#login-screen').hidden=false;});
$('#run').addEventListener('click',async()=>{if(state&&(state.orders.length||state.purchases.length||state.productionRuns.length)&&!window.confirm('Loading the sample journey resets the transactions you entered. Continue?'))return;try{render(await api('/api/benchmark','POST',{}));toast('The sample journey is in. Explore the production, sales and stock tabs.');}catch(e){toast(e.message,true);}});
$('#reset').addEventListener('click',async()=>{if(!window.confirm('Reset the demo and remove all entered purchases, runs, orders and payments?'))return;try{render(await api('/api/reset','POST',{}));toast('Demo reset to opening stock.');}catch(e){toast(e.message,true);}});
$('#dismiss').addEventListener('click',()=>$('.notice').remove());
const today=new Intl.DateTimeFormat('en-IN',{weekday:'long',month:'long',day:'numeric',year:'numeric'}).format(new Date()).toUpperCase(); $('#today').textContent=today;
refresh();
