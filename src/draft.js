import { idb } from './util.js';

const tab = crypto.randomUUID(),
  OLD = 30 * 864e5;
navigator.locks?.request('pdf-otp:' + tab, () => new Promise(() => {}));

const alive = async () =>
  new Set(((await navigator.locks?.query())?.held || []).map((l) => l.name.replace('pdf-otp:', '')));

export async function put(meta, bytes) {
  await idb.set('draftb:' + tab, bytes);
  await idb.set('draft:' + tab, { ...meta, key: tab, date: Date.now() });
}
export async function drop(key = tab) {
  await idb.del('draft:' + key);
  await idb.del('draftb:' + key);
}
export const bytes = (key) => idb.get('draftb:' + key);
export async function list() {
  const open = await alive(),
    out = [];
  for (const k of await idb.keys()) {
    if (!String(k).startsWith('draft:')) continue;
    const d = await idb.get(k);
    if (!d || open.has(d.key)) continue;
    if (Date.now() - d.date > OLD) await drop(d.key);
    else out.push(d);
  }
  return out.sort((a, b) => b.date - a.date);
}
export const when = (d) =>
  new Date(d.date).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
