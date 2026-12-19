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
   or date in YYYY-MM-DD format. Select **Open** to review, **Edit**, or
   reprint a saved record.

## Printing and backup

Choose the **ARDC Receipt** paper size, landscape, 100% scale, no margins and
no headers or footers. Disable Fit to page and borderless expansion. The
200 × 140 mm Epson standard layout aligns entries with the preprinted labels
and underlines. Long entries shrink to fit without moving off their line.
The old placement remains available as **Epson L3250 · legacy raised alignment**.
Existing manual offsets are retained; start at 0 mm when checking the new
standard alignment. Print guides on a blank sheet and measure both 100 mm
rulers before adjusting offsets. If the rulers are wrong, fix the printer
scale first. If entries are uniformly too high, increase the vertical offset;
if too low, decrease it by the measured distance. The preview outline stays
fixed when changing calibration. Uploaded scans fill the measured paper size.
Choose **Color** to print a blue line through the preprinted OFFICIAL RECEIPT
and add **INVOICE** to its right. Both marks print on each copy and reprint
when the **Include blue INVOICE** toggle (below the preview or under **3 ·
Print setup**) is turned on. Turn the toggle off for paper that already has
these marks; this setting stays in the browser. To move the two marks together,
select **Blue line and INVOICE** under **Fine-tune individual fields**.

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
