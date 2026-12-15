## 1. Shared words and the CSV writer

- [x] 1.1 `$lib/transactions.ts`: a label for every ledger kind (checked by the compiler), the row and filter types, `filterQuery`, signed amounts and the date format
- [x] 1.2 `$lib/server/csv.ts`: `toCsv(header, rows)` as in D9
- [x] 1.3 `transactions` in `ADMIN_NAV`
- [x] 1.4 Tests: `transactions.spec.ts` (labels, query strings, signs), `csv.spec.ts` (each starting character, after spaces, full-width, numbers, quotes, commas, line breaks, byte order mark), `nav.spec.ts`

## 2. Reading the ledger

- [x] 2.1 `$lib/server/transactions/queries.ts`: `parseFilter`, the filter as a condition, totals, order, paging, the member list
- [x] 2.2 `describeRows`: people, task links per source type, profile links, missing reasons
- [x] 2.3 `$lib/server/transactions/imported.ts` (pure): task phrases and `matchImportedXp`; in `describeRows` the tasks, payments nearby, and grants (giver, and the reason of an `API: addXp` row)
- [x] 2.4 Tests: `imported.spec.ts` as tables (phrases; one fit, two amounts in one second, two equal, one payment for two, 2 and 3 seconds, other member, other amount); `queries.db.spec.ts` with every scenario of the list, links, filters and imported-row requirements; that the ledger is unchanged afterwards; that 50 rows take as many queries as 5

## 3. Page and download

- [x] 3.1 `/org/transactions`: `+page.server.ts`, `+page.svelte` (filter form, totals, table on wide screens, cards on phones, paging, empty states, Download CSV)
- [x] 3.2 `GET /api/admin/transactions/csv`
- [x] 3.3 Tests: `page.server.spec.ts` and `csv/server.spec.ts` (admin 200; steward, member, trial 403; standby admin 403; visitor), `page.svelte.spec.ts` (controls show the filter, links, signs, paging keeps the filter, both empty states)

## 4. Verify

- [x] 4.1 `pnpm check`, `pnpm lint` on the touched files, `pnpm test:unit -- --run`
- [x] 4.2 In a browser with seeded data, desktop and phone width: list, filters, paging, empty states, links, download, and a steward's 403
- [x] 4.3 Time the list and the CSV on a ledger of 100,000 rows and write the result into D3
