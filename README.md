# ARDC Receipts

Double-click **ARDC Receipts** on your Windows desktop. The receipt form and
saved transactions open together. Close the window when you finish.

To set up another Windows 10 or 11 x64 PC, copy **ARDC Receipts.exe** to its
desktop. The app uses Chrome or Edge to show the form and works offline.
Everything needed for SQLite is included. Each Windows account has its own
transaction history. Copying the app alone leaves customer records behind.

## Recording a receipt

1. Enter the date, customer, amounts and payment details. You can enter the
   preprinted receipt number for lookup and duplicate checks. It never prints.
2. Enter each amount independently, including the bottom totals, amount in
   figures and amount in words. Blank fields stay blank. To record a payment,
   enter a positive **Amount due** and select **Save & Print**. The app saves
   the transaction on this computer before opening the print window.
3. Choose **Print**. If you cancel or the printer fails, your transaction stays
   saved. Select **Reprint** to try again with the same transaction number.
   **New receipt** clears the editor and retains print settings and saved records.
   Printing an alignment test with guides never saves a transaction.
4. Use **Transactions** to search by name, receipt number, transaction ID,
   or date in YYYY-MM-DD format. Select **Open** to review or reprint a
   read-only record.

## Printing and backup

The app requests a 200 × 140 mm landscape page automatically. Set scale to
100% or **Actual size**, with no margins and no headers or footers. The Epson
L3250 alignment preset includes a 2 mm printer correction; select **Other
printer · base alignment** when using a different model.
The two profiles save their alignment offsets separately in this browser. Pick
the matching profile before printing because the browser does not tell the app
which printer you selected in its print window.

If **ARDC Receipt** is not available in a printer's paper-size list, add a
custom 200 × 140 mm form in that printer's driver or in Windows **Print Server
Properties → Forms**. This is a Windows/printer-driver setting, so it may need
to be set up once for each printer or PC. The app requests the page size but
cannot silently install a driver form or choose driver-only options such as
color and paper source. Choose those options in the print window.

Choose **Color** to print a blue line through the preprinted OFFICIAL RECEIPT
and add **INVOICE** to its right. Both marks print on each copy and reprint.
For paper that already has these marks, choose **Print setup → Preprinted
heading → Leave the heading unchanged**. This setting stays in the browser.
To adjust the strike line vertically without moving the INVOICE word, select
**Strike through OFFICIAL RECEIPT** under **Fine-tune individual fields**. A
positive vertical adjustment moves it down. Test on blank paper first.

Manual adjustments and drafts are browser-specific. When moving from a
different browser or address, check the offsets in **Print setup** once.

The database is stored at `%LOCALAPPDATA%\ARDC Receipts\receipts.sqlite`.
Close all receipt windows and wait 15 seconds before copying the database
file to a private backup location. It contains customer and payment details.
Keep it outside public web folders. The app listens only on this PC while
running. Anyone with access to the PC could potentially access the records.

## For developers

Run `node --test test/transactions.test.js` to check saving, retrieval and
desktop shutdown with temporary databases. Use `node server.js --open`
to run the source version. Opening the HTML file by itself only enables
preview and printing.

Rebuild with `node desktop/build.js` on Windows x64 with Node.js 24 and the
.NET Framework compiler. Pass a local copy of the matching Node.js LICENSE as
the first argument for an offline build. The build otherwise reads it beside
node.exe or fetches it from the Node.js repository. The packaged runtime and
license unpack into a versioned folder under `%LOCALAPPDATA%\ARDC Receipts\app`.
The Windows executable is unsigned.
