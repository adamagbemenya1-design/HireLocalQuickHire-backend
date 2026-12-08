// ============================================================
//  DNS FIX FOR mongodb+srv
// ============================================================
//
//  A mongodb+srv:// connection string needs TWO DNS lookups:
//    1. SRV  - which hosts to connect to        (works fine here)
//    2. TXT  - options like replicaSet=...      (silently times out here)
//
//  Something on this machine (a DNS filtering layer) drops every
//  TXT query sent over normal DNS, for every domain. SRV, MX and A
//  queries still work, which is why the error is exactly:
//
//      queryTxt ETIMEOUT <cluster>.mongodb.net
//
//  TXT records over DNS-over-HTTPS (port 443) are NOT affected, so
//  this file lets the MongoDB driver fetch just the TXT record that
//  way. Nothing else changes: the SRV lookup, the connection string
//  and every other DNS query stay exactly as they were.
//
//  Load this file before mongoose connects - see server.js.

'use strict';

const dns = require('node:dns');
const https = require('node:https');

// Both speak the same JSON DNS API. Cloudflare first, Google as a backup.
const DOH_ENDPOINTS = [
  'https://cloudflare-dns.com/dns-query',
  'https://dns.google/resolve',
];

// Do a DNS-over-HTTPS query and return the parsed JSON.
function dohQuery(endpoint, name, type) {
  const url = `${endpoint}?name=${encodeURIComponent(name)}&type=${type}`;

  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      { headers: { accept: 'application/dns-json' }, timeout: 10000 },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`DoH ${endpoint} returned HTTP ${res.statusCode}`));
          return;
        }

        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => {
          try {
            resolve(JSON.parse(body));
          } catch (err) {
            reject(new Error(`DoH returned invalid JSON: ${err.message}`));
          }
        });
      }
    );

    req.on('timeout', () => req.destroy(new Error('DoH request timed out')));
    req.on('error', reject);
  });
}

// Turn a DoH answer into the shape dns.promises.resolve(name, 'TXT') gives:
//   [ ['authSource=admin&replicaSet=atlas-lye02g-shard-0'] ]
// DNS splits long TXT values into chunks; each chunk is a quoted string.
function txtRecordsFrom(json) {
  // Status 3 = NXDOMAIN. Status 0 with no TXT answers = no record.
  if (json.Status === 3) {
    const err = new Error(`queryTxt ENOTFOUND ${json.Question?.[0]?.name ?? ''}`);
    err.code = 'ENOTFOUND';
    err.definitive = true;
    throw err;
  }

  const answers = (json.Answer ?? []).filter((a) => a.type === 16);
  if (answers.length === 0) {
    const err = new Error(`queryTxt ENODATA ${json.Question?.[0]?.name ?? ''}`);
    err.code = 'ENODATA';
    err.definitive = true;
    throw err;
  }

  return answers.map((answer) => {
    const quoted = String(answer.data).match(/"(\\.|[^"\\])*"/g);
    if (!quoted) return [String(answer.data)];
    return quoted.map((q) => q.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\'));
  });
}

// Ask each endpoint in turn; return the first usable answer.
async function resolveTxtOverHttps(name) {
  let lastError;

  for (const endpoint of DOH_ENDPOINTS) {
    try {
      return txtRecordsFrom(await dohQuery(endpoint, name, 'TXT'));
    } catch (err) {
      // A real DNS answer (record is missing) should be returned as-is,
      // not retried against another server.
      if (err.definitive) throw err;
      lastError = err;
    }
  }

  throw lastError ?? new Error('DoH lookup failed');
}

// Save the original so every non-TXT query behaves normally.
const nativeResolve = dns.promises.resolve;

dns.promises.resolve = async function resolve(name, rrtype, ...rest) {
  if (String(rrtype).toUpperCase() !== 'TXT') {
    return nativeResolve.call(this, name, rrtype, ...rest);
  }

  try {
    return await resolveTxtOverHttps(name);
  } catch (err) {
    if (err.definitive) throw err;
    // HTTPS route failed for a network reason - fall back to plain DNS
    // so behaviour is unchanged on a healthy network.
    return nativeResolve.call(this, name, rrtype, ...rest);
  }
};

module.exports = { resolveTxtOverHttps };
