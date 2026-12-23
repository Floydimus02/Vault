/**
 * Brent crude for the Portfolio tab.
 *
 * OilPriceAPI takes the key in a request header (Authorization: Token <key>). IMPORTDATA cannot send headers,
 * so the sheet formula fails with "Could not fetch URL". This script fetches the price with the header and
 * writes it into the cell to the right of the "Crude" label, where Vault already reads it.
 *
 * Setup, once:
 *   1. Project Settings (gear) → Script properties → Add: OILPRICE_KEY = your key. The key no longer sits in the sheet.
 *   2. Delete the IMPORTDATA formula in the crude price cell (Portfolio, right of "Crude").
 *   3. Run testCrude and read the log: it shows whether the key works and what the API returns.
 *   4. Run setupCrudeTrigger once. It refreshes the price every hour.
 *
 * The free plan allows 50 requests a day. Hourly refreshes use 24, leaving room for testCrude.
 * A failed refresh keeps the last price in the cell.
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 * Copyright (C) 2026 Floydimus. Credit term: see NOTICE.md
 */
const CRUDE = { CODE: 'BRENT_CRUDE_USD', TAB: /portfolio/i, LABEL: /^(crude(\s*oil)?|brent(\s*crude)?)\b/i, EVERY_HOURS: 1 };

function crudeFetch_() {
  const key = PropertiesService.getScriptProperties().getProperty('OILPRICE_KEY');
  if (!key) throw new Error('Add OILPRICE_KEY under Project Settings → Script properties.');
  const res = UrlFetchApp.fetch('https://api.oilpriceapi.com/v1/prices/latest?by_code=' + CRUDE.CODE, {
    headers: { Authorization: 'Token ' + key }, muteHttpExceptions: true
  });
  const code = res.getResponseCode(), body = res.getContentText();
  let price = NaN, at = null;
  if (code === 200) {
    try {
      const d = JSON.parse(body).data || {};
      const p = Array.isArray(d.prices) ? d.prices.find(x => x.code === CRUDE.CODE) || d.prices[0] : d;
      price = Number(p.price != null ? p.price : p.value);
      at = p.created_at || p.timestamp || null;
    } catch (e) {}
  }
  return { code, body, price, at };
}

/** Writes the latest price next to the "Crude" label. Point the time trigger here. */
function refreshCrude() {
  const r = crudeFetch_();
  if (r.code !== 200 || !isFinite(r.price)) {
    console.error('Crude not updated. OilPriceAPI replied ' + r.code + ': ' + r.body.slice(0, 300));
    return;
  }
  const sh = SpreadsheetApp.getActive().getSheets().find(s => CRUDE.TAB.test(s.getName()));
  if (!sh) throw new Error('No Portfolio tab.');
  const v = sh.getDataRange().getValues();
  for (let i = 0; i < v.length; i++) for (let j = 0; j < v[i].length; j++) {
    if (typeof v[i][j] === 'string' && CRUDE.LABEL.test(v[i][j].trim())) {
      sh.getRange(i + 1, j + 2).setValue(r.price);
      return;
    }
  }
  throw new Error('No "Crude" label on the Portfolio tab.');
}

/** Run once from the editor. The log says whether the key works. */
function testCrude() {
  const r = crudeFetch_();
  const why = r.code === 200 ? (isFinite(r.price) ? 'Works. Brent $' + r.price + (r.at ? ' at ' + r.at : '') : 'Reply has no price.')
    : r.code === 401 ? 'Key rejected: check OILPRICE_KEY.'
    : r.code === 402 || r.code === 403 ? 'Key has no access: the trial has ended or today\'s free requests (50) are used up. Try again tomorrow.'
    : r.code === 429 ? 'Over the request limit.'
    : 'Unexpected reply.';
  console.log('HTTP ' + r.code + '. ' + why + '\n' + r.body.slice(0, 500));
}

/** Run once. Replaces any earlier crude trigger with one every hour (24 of the free plan's 50 daily requests). */
function setupCrudeTrigger() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'refreshCrude').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('refreshCrude').timeBased().everyHours(CRUDE.EVERY_HOURS).create();
  refreshCrude();
}
