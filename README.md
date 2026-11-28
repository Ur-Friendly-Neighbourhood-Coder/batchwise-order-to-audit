# Batchwise · Order-to-Audit prototype

A small, local prototype for the Winter Internship benchmark. It demonstrates the central sales and production loops with a real SQLite database, an auditable stock movement ledger, a responsive admin dashboard, and the required murukku scenario.

## Run locally

Requires Node.js 24 or newer. No package installation or internet connection is needed.

In VS Code, open this `order-to-audit` folder, press `Ctrl+Shift+P`, choose **Tasks: Run Task**, then select **Batchwise: start app**. Leave the terminal running and open <http://localhost:4173>.

Or open a terminal in this folder and run:

```powershell
npm start
```

Open <http://localhost:4173>, choose a role and sign in (the local demo password is `demo123`). Choose **Try sample journey** to load the benchmark. **Reset demo** clears all transactions and restores opening stock. The database file `data.sqlite` is created next to the app.

## Stack and design

The prototype uses a small Node.js HTTP server and Node's built-in SQLite module, so the benchmark runs without an external service or dependency installation. SQLite stores each stock movement as a signed ledger entry tied to a source document; balances are calculated as opening quantity plus movements. Local demo sessions enforce the seeded roles; deployment would need stronger account and session management.

## Implemented

- **Working transaction screens:** receive a raw-material/packaging purchase, enter a production run (batches, actual material issues, good output, damaged pouches, cartons, labour, gas/power), capture a customer order, approve and dispatch it, and record a payment. Stock checks and validation happen on the server; changes are written to SQLite and reflected in the movement ledger.
- **Demo role sign-in:** factory admin, salesman, production supervisor, accountant, and owner have different visible screens and server-side write permissions. Use password `demo123` with any role on the sign-in screen. These are demo credentials for a local prototype, not production-grade account setup.
- **Masters:** raw materials, packaging, Murukku 200 g, and sample customers are seeded. The admin can add customers and edit the Murukku batch yield and recipe quantities.
- **Reports and dashboard:** current stock and balances, order status and shortages, CGST/SGST for Tamil Nadu and IGST for other states, customer balances, planned-vs-actual recipe quantities and yield, costing, and CSV exports for sales, purchases, stock, ledger, and production.
- **Invoice print view:** a dispatched order can open a print-friendly invoice; use the browser's **Print → Save as PDF** option. GSTIN and HSN are marked as demo placeholders and must be configured before any real use.
- **Sample journey:** the button loads the exact internship benchmark. If you already entered transactions, the app asks before replacing them.
- **Benchmark:** purchase 60 kg flour at ₹45/kg; issue 40 kg flour, 10.5 L oil, 1.2 kg spice, 194 pouches (188 good + 6 damaged), and 9 cartons; produce 188 good packets; dispatch 150 to Retailer A; flag Distributor B's 32 packet shortage; record ₹4,000 payment.
- **Not implemented yet:** mobile offline sync, editable product/raw-material masters, configurable GSTIN/HSN and financial-year invoice numbering, invoice corrections/credit notes and edit history, date-filtered/PDF audit reports, ageing, and hosted deployment. Do not treat this demo as tax software or production-ready inventory control.

## Benchmark assumptions and results

- Flour is costed at weighted average after purchase: `(100 × ₹42 + 60 × ₹45) / 160 = ₹43.125/kg`.
- Oil and spice use the rates supplied in the brief; pouch and carton packaging are charged at ₹2.50 and ₹15 each.
- Actual packaging uses 194 pouches (188 good plus 6 damaged) and 9 cartons, as stated in the scenario. Flour closing is 120 kg; oil 19.5 L; spice 3.8 kg; pouches 306; cartons 21.
- Finished stock is 238 packets after the run and 88 after dispatch. Yield variance is −6%; oil consumption variance is +5%.
- Retailer A invoice: ₹7,500 taxable + ₹187.50 CGST + ₹187.50 SGST = ₹7,875. Payment ₹4,000 leaves ₹3,875 outstanding.
- Distributor B has a 32 packet shortage. Its Karnataka place of supply is recorded; if invoiced, the scenario calls for IGST.
- Production cost: flour ₹1,725 + oil ₹1,470 + spice ₹240 + pouches ₹485 + cartons ₹135 = ₹4,055 materials. Labour and gas/power add ₹1,800, so cost is ₹5,855 / 188 = **₹31.14 per good packet** (rounded for display).
- Unit conversion is not generalized in this prototype; benchmark quantities use the units shown in the brief.

## Schema

`items` contains opening balances, rates, and yield; `bom_lines` stores the standard recipe; `movements` contains signed receipts, issues, output, and dispatches with source references; `productions` stores recipe expectations, actual output and cost; `orders`, `invoices`, and `payments` capture the sales loop; `audit_log` records transaction actions. Benchmark writes occur in one SQLite transaction. The benchmark can be reset and replayed.

## Using the screens

- **Production:** the admin can change the Murukku recipe; production staff enter actual quantities and good output. The stock ledger updates only after all required quantities are available.
- **Sales & orders:** submit an order, approve it if stock covers it, then choose **Invoice & dispatch**. A shortage stays pending. Record customer money against an open invoice.
- **Inventory ledger:** enter supplier, item, quantity and rate to receive a purchase. The app updates the weighted-average material rate and stock ledger.
- **Reports:** download CSVs for opening stock, transactions and balances.

Restart `node server.js` after updating the project files. Keep that terminal open while using the app at `http://localhost:4173`.

To restart after a code update, click the black server window, press **Ctrl+C**, then run `START-APP.bat` again. The launcher opens the existing app if one is already running instead of creating a second server.
