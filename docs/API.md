# API reference
AenexTech · Agya Nie POS

Base path `/api`. JSON bodies. Every non-GET request needs the header `X-Requested-With: pos`.
Login sets the `sid` cookie. Errors are `{ "error": "message" }` with 400, 401, 403, 404, 409, 429, 500, 502 or 503.
Writes return `{ "ok": true }` or `{ "id": "uuid" }` unless shown. Money is GHS; lists return arrays.
Roles: SA super_admin (allowed everywhere), Ad admin, Ac accounts, Sa sales, Di distributor, Cu customer.

## Auth
| Route | Roles | Body → response |
|---|---|---|
| POST /auth/login | public | `{username,password}` |
| POST /auth/logout | any | |
| GET /auth/me | any | `{id,username,fullName,role,mustChangePassword}` |
| GET /auth/profile | any | `{username,phone,address,employedOn,branch}` |
| GET /auth/history | any | `[{id,loginAt,logoutAt,lastActive,current,active}]` |
| POST /auth/password | any | `{current,next}` (next 10+) |
| GET /health | public | `{status,branch}` |
| GET /dashboard/:role | that role | `{role}` |

## Users (Ad)
Admins manage only accounts, sales, distributor and customer users.

| Route | Body → response |
|---|---|
| GET /users?q= | `{users:[{id,username,fullName,role,phone,address,employedOn,active,locked}],roles,me}` |
| POST /users | `{username,password,fullName,role,phone?,address?,employedOn?}` |
| POST /users/:id/profile | `{fullName,role,phone,address,employedOn}` |
| POST /users/:id/reset-password | `{password}` |
| POST /users/:id/deactivate, /activate, /unlock | |
| GET /users/:id/activity | `[{id,action,at,by,target}]` |

## Products, customers, suppliers
| Route | Roles | Body → response |
|---|---|---|
| GET /products | Ad Ac Sa (Ac: for purchase entry) | `[{id,name,size,category,reorderLevel,stock,available,units}]` |
| POST /products, /products/:id | Ad | `{name,size,category,reorderLevel,single:unit,bulk:unit\|null}` (bulk name Pack, Crate or Box); unit `{name,bottles,retail,wholesale,deposit}` |
| POST /products/:id/stock | Ad | `{reason: received\|returned\|damaged\|expired\|count, quantity, expiryDate?, note?}` |
| GET /products/:id/history | Ad | `[{id,quantity,reason,note,expiry,at,by}]` |
| GET /customers | Ad Sa | customer records |
| POST /customers, /customers/:id | Ad Sa | `{name,phone,address}`; Ad also `{price_type,credit_limit,credit_days,is_active}` |
| POST /customers/:id/login | Ad | `{username,password}` |
| GET, POST /suppliers, /suppliers/:id | Ad Ac | `{name,contact_person,phone,address,is_active}` |

## Purchases, orders, deliveries
| Route | Roles | Body → response |
|---|---|---|
| GET /purchases | Ad Ac | `[{id,date,invoiceRef,total,method,supplier,by,items}]` |
| POST /purchases | Ad Ac | `{supplierId,date,invoiceRef?,method,reference?,items:[{productId,kind,quantity,unitCost,expiryDate?}]}` |
| GET /orders | Ad Ac Sa (Ac: to receive payment) | `[{id,invoice,customer,status,paymentType,fulfilment,goods,deposit,total,paid,items,...}]` |
| POST /orders | Ad Sa | `{customerId\|"",paymentType,fulfilment,address?,items:[{productId,kind: single\|bulk,quantity}]}` |
| POST /orders/:id/approve | Ad | approves credit |
| POST /orders/:id/cancel | creator or Ad | `{reason}` |
| POST /orders/:id/release | Sa pickup, Ad delivery | |
| GET /deliveries | Ad, Di (own) | `[{id,status,orderStatus,invoice,customer,address,items,...}]` |
| GET /deliveries/unassigned | Ad | `{orders,distributors}` |
| POST /deliveries | Ad | `{orderId,distributorId}` (also releases goods) |
| POST /deliveries/:id/complete | Ad, assigned Di | `{delivered,receivedBy,bottles,crates,note}` |

Order status: pending_payment or awaiting_approval/credit_approved → paid → released → delivered; or cancelled.

## Payments, debts, returns, accounts
| Route | Roles | Body → response |
|---|---|---|
| GET /payments | Ac Ad | receipts with `balance,status,url` |
| POST /payments | Ac | `{orderId,method: cash\|paystack\|mobile_money\|bank\|cheque,amount,payer,reference?}` → `{id,url?}` |
| POST /payments/:id/check | Ac | `{status}` from Paystack |
| POST /payments/:id/cancel | Ac | |
| POST /payments/:id/approve | Ad (not recorder) | manual payments |
| GET /debtors | Ad Ac | `{bands,debtors:[{id,name,phone,balance,overdue,days,flag,invoices}]}` |
| GET /debtors/flags | Ad Sa | `{customerId:{days,flag}}` |
| POST /debtors/:id/repay | Ac | `{amount,method,payer,reference?}`, oldest first |
| POST /debtors/opening | Ad | `{customerId,amount,due}` |
| POST /debtors/bands | SA | `{yellow,orange,red,dark_red}` |
| GET /returns | Sa Ac Ad (Ac: returns list only) | `{returns,orders:[{id,invoice,recent,items}]}` |
| POST /returns | Sa | `{orderId,kind: empties\|goods,reason?,refundTo: cash\|debt,lines:[{itemId,units,bottlesBack,bottlesLost,cratesBack,cratesLost}]}` → `{id}` (pending) |
| POST /returns/:id/approve, /reject | Ad (not recorder) | approval restocks wrong products |
| POST /returns/:id/pay | Ac | approved returns only → `{cash}` |
| GET /accounts | Ad Ac | `{balances:[[name,amount]],entries,counts}` |
| POST /accounts/entries | Ac (opening: Ad) | `{kind: opening\|expense\|transfer,from?,to?,amount,description}` |
| POST /accounts/entries/:id/void | Ad | `{reason}` |
| POST /accounts/counts | Ac | `{counted,note?}` |
| POST /accounts/counts/:id/approve, /reject | Ad (not counter) | |

## Dashboard, reports, portal, backups
| Route | Roles | Body → response |
|---|---|---|
| GET /summary | staff | `{tiles,recent?,chart?,payments?}` by role |
| GET /reports/:type?period=&date=&format= | staff | types: sales, payments, profit, trend, stock, purchases, expenses, debtors, employees; period day\|week\|month\|quarter\|year; format json\|xlsx\|pdf. Sa and Di: employees only (own). Ac: no stock report. json `{title,subtitle,columns,rows}` |
| GET /portal | Cu | `{orders,payments}` for that customer only |
| GET, POST /backups | Ad | `{local,pendrive,cloud}` each `{at,error?}` |
