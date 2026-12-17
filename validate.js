#!/usr/bin/env node
// Validate the Thai TOU off-peak calendar files: <utility>/<year>.json next to this script.
//
// Usage:  node validate.js            check every file
//         node validate.js mea/2027.json   check one file
//
// Checks: year and utility match the file path; timezone is Asia/Bangkok;
// every date is a real date inside that year; no duplicates; dates sorted;
// "on_weekday" agrees with the actual day of the week; on_peak has at least
// one valid day and HH:MM start/end times. Also reports (as a warning, not an error)
// when two utilities list different weekday holidays for the same year.
// Exit 0 = no errors, 1 = errors found. No dependencies.
'use strict';
const fs = require('fs');
const path = require('path');

const root = __dirname;
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

function listFiles() {
  const args = process.argv.slice(2);
  if (args.length) return args.map((a) => path.resolve(root, a));
  const out = [];
  for (const d of fs.readdirSync(root, { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    for (const f of fs.readdirSync(path.join(root, d.name))) {
      if (/^\d{4}\.json$/.test(f)) out.push(path.join(root, d.name, f));
    }
  }
  return out.sort();
}

let errors = 0;
const err = (file, msg) => { errors++; console.log(`ERROR ${file}: ${msg}`); };
const weekdaySets = {}; // year -> { utility -> "d1,d2,..." }

for (const file of listFiles()) {
  const rel = path.relative(root, file).replace(/\\/g, '/');
  let j;
  try { j = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { err(rel, `not valid JSON: ${e.message}`); continue; }

  const fileYear = Number(path.basename(file, '.json'));
  const fileUtility = path.basename(path.dirname(file)).toUpperCase();
  const utilityMatchesDirectory = ['MEA', 'PEA'].includes(fileUtility) && j.utility === fileUtility;
  if (j.schema !== 1) err(rel, `schema is ${j.schema}, expected 1`);
  if (j.year !== fileYear) err(rel, `"year" is ${j.year} but the file is ${fileYear}.json`);
  if (!utilityMatchesDirectory) err(rel, '"utility" must be "MEA" in mea/ or "PEA" in pea/');
  if (j.timezone !== 'Asia/Bangkok') err(rel, '"timezone" must be "Asia/Bangkok"');

  const op = j.on_peak || {};
  if (!Array.isArray(op.days) || !op.days.length || !op.days.every((d) => DAYS.includes(d))) {
    err(rel, 'on_peak.days must be a non-empty list of sun..sat');
  }
  if (!HHMM.test(op.start || '') || !HHMM.test(op.end || '')) err(rel, 'on_peak.start/end must be HH:MM');
  else if (op.start >= op.end) err(rel, 'on_peak.start must be before on_peak.end');

  const hol = Array.isArray(j.holidays) ? j.holidays : [];
  if (!hol.length) err(rel, 'holidays is empty or missing');
  const seen = new Set();
  let prev = '';
  for (const h of hol) {
    const d = h.date || '';
    const dt = new Date(`${d}T12:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || isNaN(dt) || dt.toISOString().slice(0, 10) !== d) { err(rel, `bad date "${d}"`); continue; }
    if (dt.getUTCFullYear() !== fileYear) err(rel, `${d} is outside ${fileYear}`);
    if (seen.has(d)) err(rel, `${d} listed twice`);
    if (d < prev) err(rel, `${d} is out of order (after ${prev})`);
    seen.add(d); prev = d;
    const wd = dt.getUTCDay();
    const isWeekday = wd >= 1 && wd <= 5;
    if (h.on_weekday !== isWeekday) err(rel, `${d} is a ${DAYS[wd]} but on_weekday is ${h.on_weekday}`);
    if (!h.name) err(rel, `${d} has no name`);
  }

  const wk = hol.filter((h) => h.on_weekday).map((h) => h.date);
  if (utilityMatchesDirectory) (weekdaySets[fileYear] ||= {})[fileUtility] = wk.join(',');
  console.log(`checked ${rel}: ${hol.length} dates, ${wk.length} on weekdays, on-peak ${op.days} ${op.start}-${op.end}`);
}

for (const [year, byUtil] of Object.entries(weekdaySets)) {
  const vals = Object.entries(byUtil);
  if (vals.length > 1 && new Set(vals.map(([, v]) => v)).size > 1) {
    console.log(`WARNING ${year}: utilities list different weekday holidays — check against the source images:`);
    for (const [u, v] of vals) console.log(`  ${u}: ${v}`);
  }
}

console.log(errors ? `${errors} error(s)` : 'no errors');
process.exit(errors ? 1 : 0);
