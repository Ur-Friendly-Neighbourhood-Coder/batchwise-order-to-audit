# Batchwise design note

## Data model

```mermaid
erDiagram
  ITEMS ||--o{ MOVEMENTS : "stock changes"
  ITEMS ||--o{ PURCHASES : "received as"
  ITEMS ||--o{ BOM_LINES : "recipe input"
  CUSTOMERS ||--o{ ORDERS : places
  ORDERS ||--o| INVOICES : billed by
  INVOICES ||--o{ PAYMENTS : settled by
  ITEMS ||--o{ PRODUCTIONS : "finished product"
  USERS ||--o{ ORDERS : submits
  ITEMS {
    text id PK
    text name
    text category
    real opening
    real rate
    integer yield_per_batch
  }
  BOM_LINES {
    text product_id
    text input_item_id
    real qty_per_batch
  }
  MOVEMENTS {
    integer id PK
    text item_id FK
    real qty
    text kind
    text source
  }
  CUSTOMERS {
    text id PK
    text name
    text state
    real price
  }
  ORDERS {
    text id PK
    text customer
    text state
    integer qty
    text salesman
  }
  INVOICES {
    text id PK
    text order_id FK
    integer total_paisa
  }
  PAYMENTS {
    integer id PK
    text invoice_id FK
    integer amount_paisa
  }
  AUDIT_LOG {
    integer id PK
    text actor
    text action
    text entity_id
  }
```

## Stock and production

Each stock movement has a signed quantity and a source reference (`PUR-…`, `PR-…`, or `INV-…`). The app derives an item's balance as its opening quantity plus all movement quantities. A purchase adds a receipt; a production run issues ingredients and packaging and adds good packets; dispatch removes finished packets. A failed stock check rolls back the transaction.

The Murukku 200 g recipe is stored in `bom_lines`: one batch plans 40 kg flour, 10 L oil, 1.2 kg spice mix, 200 pouches and 10 cartons; the product stores an expected yield of 200 packets. The admin can edit the recipe in the app. Each run records recipe expectations alongside actual issues, output and damaged pouches. A variance above 3% is a review flag.

## Valuation and costing

Purchases update the weighted-average material rate. Invoice totals, GST, and payment amounts are stored as integer paisa. Material cost is rounded to paise per input line. Run cost is material cost plus the entered labour and gas/power cost; cost per packet is run cost divided by good packets. The brief's benchmark yields ₹5,855 total run cost and about ₹31.14 per good packet.

## Assumptions and limits

This is a local demo with invented customers and test credentials. GST is calculated at the exercise's 5% rate: split equally into CGST/SGST for Tamil Nadu and use IGST for another state. The print view can be saved as PDF, but GSTIN and HSN are clearly marked placeholders; it is not a legally compliant tax invoice and must not be used for tax filing. Role permissions are enforced by the local server, but demo passwords are shared and are not suitable for deployment. The audit log records who performed transaction actions; edit history and credit notes still need to be added.

Only the Murukku recipe can be edited today; product and raw-material master forms and multi-product recipes remain future work. Mobile offline order sync, edit history/credit notes, date-filtered PDF reports, receivables ageing, and hosted deployment also remain future work.
