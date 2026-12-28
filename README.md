<p align="center"><img src="docs/logo.svg" width="84" alt=""></p>
<h1 align="center">dobara</h1>
<p align="center">Finds sales that reached FBR's Digital Invoicing twice, while you can still cancel them.<br>For businesses, accountants and developers in Pakistan.</p>
<p align="center"><a href="https://github.com/naimatullah32/dobara/actions/workflows/test.yml"><img src="https://github.com/naimatullah32/dobara/actions/workflows/test.yml/badge.svg" alt="test"></a></p>

<p align="center"><img src="assets/page.png" width="720" alt="The page shows three invoices that reached FBR twice, with the sales tax and the hours left to cancel each one"></p>

Your software sends an invoice to FBR. FBR accepts it, but the internet drops before the answer comes back. The software thinks it failed and sends it again. Now FBR has two invoices for one sale, and you owe the sales tax twice.

Your software shows one invoice, so nobody notices. FBR's API has [no way to look up sent invoices](https://download1.fbr.gov.pk/Docs/20257301172130815TechnicalDocumentationforDIAPIV1.12.pdf) and describes nothing that stops a second copy. [PRAL's user manual](https://dicrm.pral.com.pk/assets/docs/Manuals/Digital%20Invoicing%20User%20Manual%20-%20v1.6.pdf) (v1.6, section 4.2) tells you to submit the invoice again after a lost connection, without a warning to check first. You have 72 hours to cancel the extra one yourself. After that you need the Commissioner's approval.

## Check your invoices

Download the list of your invoices from FBR's portal as an Excel file. Then either:

**In the browser.** Download this repository, open `docs/index.html` and add the file. It is in English and Roman Urdu. Nothing is uploaded: the page has no server and is not allowed to connect to one.

**As a command.** You need [Node.js](https://nodejs.org) 20 or newer.

```
npx github:naimatullah32/dobara check fbr.xlsx --mine sales.xlsx
```

```
3 invoices reached FBR twice, Rs 61,020 of sales tax too much

Sent twice. Your register has this sale fewer times than FBR.

  Al Noor Traders, sales tax Rs 15,300
    keep   1234567DI1798374018000  27 Dec, 17:20:18
    extra  1234567DI1798374050000  27 Dec, 17:20:50, 32 seconds later
    Cancel it yourself before Wed 30 Dec, 17:20 (53 hours left).
```

`--mine` is your own sales register. It is optional, but it tells a double from a customer who really bought the same thing twice. It also lists sales that are in only one of the two files. Add `--csv findings.csv` to save the result.

No file at hand? Try [example-fbr.xlsx](docs/example-fbr.xlsx) and [example-register.xlsx](docs/example-register.xlsx).

## Test your software

`dobara test` starts a stand-in for FBR on your computer. It accepts the first invoice and then loses the reply, as a bad connection does. Nothing goes to the real FBR.

```
npx github:naimatullah32/dobara test
```

Put the address it shows in your software in place of `https://gw.fbr.gov.pk`, send one test invoice, wait until the software gives up, and press Ctrl+C.

```
  accepted        1234567DI1798419417485  Test Buyer  (reply lost)
  ACCEPTED AGAIN  1234567DI1798419417491  Test Buyer  (2 times now)

Your software sends twice. 1 sale became 2 invoices at FBR.
```

For an automatic check, `dobara test -- npm test` runs a command with the address in `FBR_BASE_URL` and ends with exit code 1 when an invoice came twice. `--lose silence` never answers, and `--lose 502` answers with an error page.

## Stop it in your code

For Node.js, `sendOnce` lets each invoice out once, even with several processes or after a crash. Install it with `npm install github:naimatullah32/dobara`.

```js
import { sendOnce, NotSure } from 'dobara'

try {
  const answer = await sendOnce('INV-204', () => postToFbr(invoice))
} catch (e) {
  if (e instanceof NotSure) markForReview('INV-204') // FBR may have it. Do not send it again.
  else throw e // It never left your computer. Trying again is fine.
}
```

`postToFbr` is your own function. It returns FBR's JSON answer. When someone has looked in FBR's list, call `settle('INV-204', fbrNumber)` if the invoice is there, or `clear('INV-204')` if it is not. `unsure()` lists the ones still open.

The notes are kept in a folder named `.dobara`. Use another with `{ dir }`, and share that folder if several computers send invoices.

## How it decides

FBR's invoice number holds the time FBR accepted it. `7000007DI1747119701593`, the sample in FBR's specification, is 13 May 2025 at 12:01:41, the same time as in the sample's `dated` field. So the list alone shows that two equal invoices came 32 seconds apart, and when the 72 hours end.

| Result | Meaning |
| --- | --- |
| Sent twice | A registered buyer, and your register has the sale fewer times than FBR |
| Almost certainly sent twice | No register given. Same registered buyer and same lines within 3 minutes |
| Check these | Same buyer and lines within 3 days, or walk-in sales that look the same |

I tested it on six made-up lists of about 6,000 invoices each, with doubles and real repeat sales mixed in. With a register it marked 159 invoices of registered buyers as sent twice, and 156 were. The other 3 were real repeat sales that I had left out of the register on purpose.

## What it can't do

- **Walk-in customers.** Fifty people can buy the same burger in one day. The lists can show that there is one too many, but not which one.
- **Cancel for you.** FBR's API has no way to do that. You do it in FBR's portal. Look at the invoice there first, and check which copy your customer has.
- **Know every rule.** It counts 72 hours, or to the end of the month if that is sooner. The 72 hours are from [Sales Tax General Order 01 of 2026](https://download1.fbr.gov.pk/Docs/2026331133557466STGO01of2026.pdf). The month end is from [PRAL's manual](https://dicrm.pral.com.pk/assets/docs/Manuals/Digital%20Invoicing%20User%20Manual%20-%20v1.6.pdf). The manual has more limits that this tool does not check: all changes together may not pass 10% of last month's sales, and invoices already linked to Annexure-C can't be changed.
- **Read every file.** It reads `.xlsx` and `.csv`, and finds the columns by their headings. It knows the table of the search page and the statuses from PRAL's manual, but I had no real export from FBR to test with. If yours doesn't work, open an issue with only the heading row.

It has not been tested against the real FBR service. This is a tool and not tax advice, and it is not connected with FBR or PRAL.

## Similar tools

[di-doctor](https://github.com/ahmadnisar-boop/di-doctor) checks an invoice against FBR's rules before you send it. [fbr-reconciliation-app](https://github.com/owaisyosuf/fbr-reconciliation-app) compares two monthly reports in detail with Python and LibreOffice.

## License

[MIT](LICENSE)
