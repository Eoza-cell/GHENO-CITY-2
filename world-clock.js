'use strict';

const VIRTUAL_START_UTC = Date.UTC(2024, 2, 31, 4, 44, 0);
const CLOCK_KEY = 'atr_world_clock_timestamp_utc';

function formatWorldDate(timestamp) {
  const date = new Date(timestamp);
  const year = 23 + (date.getUTCFullYear() - 2024);
  const months = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
  const month = months[date.getUTCMonth()];
  const day = date.getUTCDate();
  const hours = String(date.getUTCHours()).padStart(2, '0');
  const minutes = String(date.getUTCMinutes()).padStart(2, '0');
  const isDay = date.getUTCHours() >= 6 && date.getUTCHours() < 18;
  const timeIcon = isDay ? '☀️' : '🌙';
  return { year, month, day, hours, minutes, isDay, formatted: 'An ' + year + ', ' + day + ' ' + month + ' | ' + timeIcon + ' ' + hours + ':' + minutes, rawDate: date };
}

async function getPersistentRPTime(playerActionsCount = 1) {
  const { Creds } = require('./database');
  const actions = Math.max(1, Math.min(12, Math.floor(Number(playerActionsCount) || 1)));
  const incrementMs = actions * 10 * 60 * 1000;
  let record = await Creds.findByPk(CLOCK_KEY);
  let previous = record ? Number(record.value) : VIRTUAL_START_UTC;
  if (!Number.isFinite(previous) || previous < VIRTUAL_START_UTC) previous = VIRTUAL_START_UTC;
  const next = previous + incrementMs;
  if (record) await record.update({ value: String(next) });
  else {
    try { await Creds.create({ key: CLOCK_KEY, value: String(next) }); }
    catch (error) {
      record = await Creds.findByPk(CLOCK_KEY);
      if (!record) throw error;
      const racedNext = Math.max(Number(record.value) || VIRTUAL_START_UTC, next);
      await record.update({ value: String(racedNext) });
      return formatWorldDate(racedNext);
    }
  }
  return formatWorldDate(next);
}

// Legacy synchronous clock retained for older UI panels.
const serverLaunchTime = Date.now();
function getRPTime(playerActionsCount = 0) {
  const actionMs = Math.max(0, Number(playerActionsCount) || 0) * 10 * 60 * 1000;
  const elapsedMs = Math.max(0, Date.now() - serverLaunchTime);
  return formatWorldDate(VIRTUAL_START_UTC + elapsedMs + actionMs);
}

function getWorldHeader() {
  const time = getRPTime();
  return '❖ ═════ ◈ AFTER THE REBIRTH ◈ ═════ ❖\\n   📅 ' + time.formatted + '\\n❖ ═════════════════════════════════ ❖';
}

module.exports = { getRPTime, getPersistentRPTime, getWorldHeader };
