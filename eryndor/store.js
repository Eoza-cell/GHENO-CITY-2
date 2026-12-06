'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const DIR = process.env.ERYNDOR_DATA_DIR || path.join(process.cwd(), 'eryndor-data');
const FILE = path.join(DIR, 'records.json');
let pool;
async function db() {
 if (!process.env.DATABASE_URL) return null;
 if (!pool) {
  const { Pool } = require('pg');
  const options = { connectionString: process.env.DATABASE_URL };
  if (process.env.DATABASE_SSL !== 'false') options.ssl = { rejectUnauthorized: false };
  pool = new Pool(options);
  await pool.query('CREATE TABLE IF NOT EXISTS eryndor_records (id TEXT PRIMARY KEY, type TEXT NOT NULL CHECK(type IN (\'fiche\',\'quete\',\'rapport\',\'necrobank\')), status TEXT NOT NULL DEFAULT \'pending\', creator TEXT NOT NULL, payload JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), validated_by TEXT, validated_at TIMESTAMPTZ)');
 }
 return pool;
}
function readLocal() {
 fs.mkdirSync(DIR, { recursive: true });
 if (!fs.existsSync(FILE)) fs.writeFileSync(FILE, '[]', 'utf8');
 return JSON.parse(fs.readFileSync(FILE, 'utf8'));
}
function writeLocal(items) {
 fs.mkdirSync(DIR, { recursive: true });
 fs.writeFileSync(FILE, JSON.stringify(items, null, 2), 'utf8');
}
async function create(type, creator, payload) {
 const id = crypto.randomBytes(4).toString('hex').toUpperCase();
 const p = await db();
 if (p) await p.query('INSERT INTO eryndor_records(id,type,creator,payload) VALUES($1,$2,$3,$4)', [id,type,creator,payload]);
 else {
  const items = readLocal();
  items.push({ id:id, type:type, status:'pending', creator:creator, payload:payload, createdAt:new Date().toISOString() });
  writeLocal(items);
 }
 return { id:id, type:type, status:'pending', creator:creator, payload:payload };
}
async function list(status, limit) {
 status = status || 'pending';
 limit = limit || 10;
 const p = await db();
 if (p) {
  const r = await p.query('SELECT * FROM eryndor_records WHERE status=$1 ORDER BY created_at DESC LIMIT $2', [status,limit]);
  return r.rows;
 }
 return readLocal().filter(x => x.status === status).slice(-limit).reverse();
}
async function validate(id, admin) {
 const p = await db();
 if (p) {
  const r = await p.query('UPDATE eryndor_records SET status=\'validated\',validated_by=$2,validated_at=NOW() WHERE id=$1 AND status=\'pending\' RETURNING *', [id.toUpperCase(),admin]);
  return r.rows[0] || null;
 }
 const items = readLocal();
 const item = items.find(x => x.id === id.toUpperCase() && x.status === 'pending');
 if (!item) return null;
 item.status = 'validated';
 item.validatedBy = admin;
 item.validatedAt = new Date().toISOString();
 writeLocal(items);
 return item;
}
module.exports = { create, list, validate };
