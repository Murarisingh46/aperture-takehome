# Design and measured results

## One order, three views

Express renders the worklist with EJS. HTMX sends authenticated search and filter requests and replaces the results table. Assignment and booking use side panels. The search stays in the URL, and the client restores the table position after assignment. These interactions need only a small amount of browser state. The application leaves image storage and viewing to the imaging centre’s existing system.

PostgreSQL holds centres, staff, sessions, patients, radiologists and orders. Composite foreign keys prevent an order from referencing another centre’s patient or radiologist. Every staff query derives its centre from the authenticated session. A doctor must also own the assignment. Registration consumes a hashed, expiring invite in the transaction that creates the account. The invite fixes the role and centre. A salted scrypt hash verifies each password.

## Writes and reads

| Operation | HTTP entry point | Consistency and access |
| --- | --- | --- |
| Book and find a study | POST /orders and GET / | A per-centre booking key makes a retried submission safe. The queue index starts with centre and booking time. Search combines a centre predicate, text matching and pagination. |
| Assign | POST /orders/:id/assignment | Verifies the reader’s centre and the revision displayed to the operator. |
| Configure and draft | POST /templates/:key and POST /doctor/studies/:id/draft | Centre-specific CT brain and MRI knee templates supply starting text. A draft stores its own fields in an append-only revision. |
| Sign and amend | POST /doctor/studies/:id/sign | The transaction locks the study, checks the signed version and draft revision, renders the displayed content, and inserts the immutable signature snapshot and PDF bytes. A stale editor receives HTTP 409 and retains its local text. |
| Read a signed version | GET /doctor/studies/:id/versions/:version/pdf | Returns the stored bytes for that version after checking centre and ownership. An amendment appends a version. |
| Share and revoke | Doctor’s patient-link form and the public patient page/download | A random 256-bit token identifies one signed version. Both endpoints check its digest, expiry, revocation and whether the version is current. Responses disable caching. |

Rendering a small text PDF with PDFKit during signing means the signed record and its downloadable file become visible together. A render failure rolls back the write. This avoids a job queue in the eight-hour implementation. Long reports hold the study lock during rendering. At higher volume, rendering time and storage growth would guide a move to a transactional job and private object storage.

## Performance

Apple M3, Node 26.13.1, PostgreSQL 17.12. The local benchmark starts with **1,000,000 orders, 500 centres, 2,000 orders per centre**. Four concurrent HTTP clients rotate through 20 active centres using desk and doctor sessions. Each operation has 20 warm-ups and 200 measured requests. The nearest-rank p95 is the 190th sorted measurement. Searches mix order and patient identifiers, partial patient names, scan names and misses.

| Authenticated operation | p50 | p95 | p95 target |
| --- | ---: | ---: | ---: |
| Worklist search, through results HTML | 7.59 ms | 13.59 ms | <200 ms |
| Booking, through HTTP 204 confirmation | 2.04 ms | 9.80 ms | <100 ms |
| Save a draft, including redirected editor GET | 4.36 ms | 24.26 ms | <100 ms |
| Fetch signed report, through final PDF byte | 2.08 ms | 7.77 ms | <100 ms |

Run **npm run bench** to reproduce the workload and print fresh results. Draft POST alone measured 12.39 ms at p95. Each run validates returned rows or response bodies, checks fetched PDFs against stored bytes, and checks the final count of 1,000,220 orders. These figures cover local application and database latency. A production network, uneven centre sizes, different cache conditions or more simultaneous users can change them.

A fresh-clone rerun during packaging returned p95 values of **9.49 ms** for search, **4.94 ms** for booking, **11.92 ms** for the draft round trip and **7.11 ms** for PDF fetch. The draft POST alone was **8.76 ms**. All 800 measured responses passed validation.

**Signing latency was measured separately.** On a one-page CT brain report, Chrome measured **396 ms** from the first Sign click to the PDF link appearing and **478 ms** to receipt of the complete 18,015-byte authenticated PDF, under the five-second target. The app was local and used a remote PostgreSQL instance for this run. The measurement ended at the final PDF byte, before viewer paint. Reopening v1 after correcting and signing v2 returned byte-identical v1 content. This is a single end-to-end observation. The 7.77 ms figure above measures fetching an already-signed local PDF.
