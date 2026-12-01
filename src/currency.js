'use strict';
// Drop 1.5: every price in the currency you choose. Pure (UMD): used by main, the renderer, the web shim and the
// unit tests. Rates come once a day from open.er-api.com (the ECB's via frankfurter.dev as a fallback; no key, no personal data sent), are kept
// with their date, and keep working offline. Conversion is for display only: price drops are still compared in the
// store's own currency (src/prices.js).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DropCurrency = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  // 1.6.1: every currency in the world. The rates come once a day from open.er-api.com (ExchangeRate-API's free,
  // keyless feed: about 166 currencies, sends CORS headers, so the web version uses it too); the ECB rates through
  // frankfurter.dev are the fallback for the ~30 currencies they cover.
  const URL = 'https://open.er-api.com/v6/latest/USD';
  const FALLBACK = 'https://api.frankfurter.dev/v1/latest?base=USD';
  const SOURCES = [URL, FALLBACK];
  const DAY = 864e5;
  // every ISO 4217 currency in use (no funds, metals or retired codes)
  const CODES = ('AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD CAD CDF CHF CLP CNY COP CRC CUP CVE CZK '
    + 'DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD KYD KZT '
    + 'LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF '
    + 'SAR SBD SCR SDG SEK SGD SHP SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD UYU UZS VES VND VUV WST XAF XCD XCG XOF XPF YER ZAR ZMW ZWG').split(' ');
  // the ones most people pick, shown first in the picker after this computer's own
  const COMMON = 'USD EUR GBP JPY CAD AUD CHF CNY INR HKD SGD NZD SEK NOK DKK KRW MXN BRL AED SAR ZAR TRY PLN'.split(' ');
  const NAMES = { USD: 'US dollar', EUR: 'Euro', GBP: 'British pound', JPY: 'Japanese yen', CNY: 'Chinese yuan', XCG: 'Caribbean guilder', ZWG: 'Zimbabwe gold', SLE: 'Sierra Leonean leone', VES: 'Venezuelan bolivar' };
  // a usable BCP 47 tag from what the system says (en_US.UTF-8, C, POSIX): Intl throws on those, which left every
  // currency named by its code (1.7 fix)
  function tag(locale) {
    const t = String(locale || '').split(/[.@]/)[0].replace(/_/g, '-');
    if (!t || /^(c|posix)$/i.test(t)) return 'en';
    try { return Intl.getCanonicalLocales(t)[0] || 'en'; } catch { return 'en'; }
  }
  let dn = null;
  const UNITS = /^(dollars?|pounds?|euros?|yen|yuan|francs?|kron[ae]r?|kronor|pesos?|rupees?|rupiah|rand|reals?|dinars?|dirhams?|riyals?|rials?|won|shillings?|lira|zloty|forint|koruna|leu|lev|lek|baht|ringgit|dong|kip|kyat|taka|naira|cedi|kwacha|birr|guilders?|florin|gold|leone|bol[ií]vars?|sol|col[oó]n|quetzal|lempira|c[oó]rdoba|guarani|boliviano|manat|som|sum|tenge|lari|dram|hryvnia|rubles?|roubles?|marks?|denar|dalasi|ariary|ouguiya|pataca|pula|loti|lilangeni|metical|kwanza|afghani|ngultrum|rufiyaa|kina|tala|vatu|gourde|balboa|escudos?|riel|tugrik|t[oö]gr[oö]g|ruble|unit|sterling)$/i;
  function nameOf(c, locale = 'en') {
    locale = tag(locale);
    if (NAMES[c] && /^en\b/.test(locale)) return NAMES[c];
    try {
      if (!dn || dn.l !== locale) dn = { l: locale, f: new Intl.DisplayNames([locale, 'en'], { type: 'currency' }) };
      const n = dn.f.of(c);
      // 1.7.3 (audit D-06): one style for every name, "Canadian dollar" like "US dollar": the unit is lower case in English
      if (n && n !== c) { const t = n.charAt(0).toUpperCase() + n.slice(1); return /^en\b/.test(locale) ? t.split(' ').map((w, i) => (i && UNITS.test(w) ? w.toLowerCase() : w)).join(' ') : t; }
    } catch {}
    return NAMES[c] || c;
  }
  function symbolOf(c, locale) {
    locale = tag(locale);
    try {
      const p = new Intl.NumberFormat(locale || 'en', { style: 'currency', currency: c, currencyDisplay: 'narrowSymbol' }).formatToParts(1).find(x => x.type === 'currency');
      return p ? p.value : c;
    } catch { return c; }
  }
  const CURRENCIES = CODES.map(c => [c, nameOf(c)]);
  const SET = new Set(CODES);
  // where people live, and the currency they pay in (the euro area is added below)
  const EURO = 'AD AT BE CY DE EE ES FI FR GR HR IE IT LT LU LV MC ME MT NL PT SI SK SM VA XK'.split(' ');
  const REGION = {};
  ('AE:AED AF:AFN AL:ALL AM:AMD AO:AOA AR:ARS AU:AUD AW:AWG AZ:AZN BA:BAM BB:BBD BD:BDT BG:BGN BH:BHD BI:BIF BM:BMD BN:BND BO:BOB BR:BRL BS:BSD BT:BTN BW:BWP '
    + 'BY:BYN BZ:BZD CA:CAD CD:CDF CH:CHF LI:CHF CL:CLP CN:CNY CO:COP CR:CRC CU:CUP CV:CVE CZ:CZK DJ:DJF DK:DKK GL:DKK FO:DKK DO:DOP DZ:DZD EG:EGP ER:ERN ET:ETB FJ:FJD '
    + 'FK:FKP GB:GBP GE:GEL GH:GHS GI:GIP GM:GMD GN:GNF GT:GTQ GY:GYD HK:HKD HN:HNL HT:HTG HU:HUF ID:IDR IL:ILS PS:ILS IN:INR IQ:IQD IR:IRR IS:ISK JM:JMD JO:JOD JP:JPY '
    + 'KE:KES KG:KGS KH:KHR KM:KMF KP:KPW KR:KRW KW:KWD KY:KYD KZ:KZT LA:LAK LB:LBP LK:LKR LR:LRD LS:LSL LY:LYD MA:MAD MD:MDL MG:MGA MK:MKD MM:MMK MN:MNT MO:MOP '
    + 'MR:MRU MU:MUR MV:MVR MW:MWK MX:MXN MY:MYR MZ:MZN NA:NAD NG:NGN NI:NIO NO:NOK NP:NPR NZ:NZD OM:OMR PA:PAB PE:PEN PG:PGK PH:PHP PK:PKR PL:PLN PY:PYG QA:QAR '
    + 'RO:RON RS:RSD RU:RUB RW:RWF SA:SAR SB:SBD SC:SCR SD:SDG SE:SEK SG:SGD SH:SHP SL:SLE SO:SOS SR:SRD SS:SSP ST:STN SV:USD SY:SYP SZ:SZL TH:THB TJ:TJS TM:TMT '
    + 'TN:TND TO:TOP TR:TRY TT:TTD TW:TWD TZ:TZS UA:UAH UG:UGX US:USD PR:USD EC:USD UY:UYU UZ:UZS VE:VES VN:VND VU:VUV WS:WST CM:XAF CF:XAF TD:XAF CG:XAF GQ:XAF '
    + 'GA:XAF AG:XCD DM:XCD GD:XCD KN:XCD LC:XCD VC:XCD CW:XCG SX:XCG BJ:XOF BF:XOF CI:XOF GW:XOF ML:XOF NE:XOF SN:XOF TG:XOF PF:XPF NC:XPF WF:XPF YE:YER ZA:ZAR ZM:ZMW ZW:ZWG')
    .split(' ').forEach(p => { const [r, c] = p.split(':'); REGION[r] = c; });
  for (const r of EURO) REGION[r] = 'EUR';
  const known = (c) => SET.has(c);
  // the picker's list: this computer's currency, the common ones, then every other by name; q matches code, name or symbol
  function pickerList(locale, first) {
    const top = [...new Set([first, ...COMMON].filter(known))];
    const rest = CODES.filter(c => !top.includes(c)).map(c => [c, nameOf(c, locale || 'en')]).sort((a, b) => a[1].localeCompare(b[1])).map(x => x[0]);
    return [...top, ...rest].map(c => ({ code: c, name: nameOf(c, locale || 'en'), symbol: symbolOf(c, locale) }));
  }
  function matches(o, q) {
    q = String(q || '').trim().toLowerCase();
    if (!q) return true;
    return o.code.toLowerCase().includes(q) || o.name.toLowerCase().includes(q) || (o.symbol && o.symbol.toLowerCase() === q) || (o.symbol && o.symbol.length > 1 && o.symbol.toLowerCase().includes(q));
  }

  // the currency of a locale such as en-GB or de_DE (USD when the region is not known)
  function defaultCurrency(locale) {
    const m = /[-_]([A-Za-z]{2})\b/.exec(String(locale || ''));
    return (m && REGION[m[1].toUpperCase()]) || 'USD';
  }
  // what the person picked: 'auto' (this computer's region), 'store' (each store's own) or a code
  function resolve(choice, locale) {
    if (choice === 'store') return '';
    if (choice && choice !== 'auto' && known(choice)) return choice;
    return defaultCurrency(locale);
  }
  // { base, date, rates, t } from a rates answer: open.er-api.com ({ result, base_code, time_last_update_unix, rates }),
  // frankfurter.dev ({ base, date, rates }) or the currency-api mirror ({ date, usd: { eur: ... } }); null when it is not one
  function parseRates(j, t = Date.now()) {
    if (!j || typeof j !== 'object' || j.result === 'error') return null;
    let base = j.base || j.base_code, src = j.rates, date = j.date;
    if (!src && j.usd && typeof j.usd === 'object') { base = 'USD'; src = {}; for (const [k, v] of Object.entries(j.usd)) src[k.toUpperCase()] = v; }
    if (!src || typeof src !== 'object') return null;
    if (!date && j.time_last_update_unix > 0) date = new Date(j.time_last_update_unix * 1000).toISOString().slice(0, 10);
    base = /^[A-Z]{3}$/.test(base || '') ? base : 'USD';
    const rates = { [base]: 1 };
    for (const [k, v] of Object.entries(src)) if (/^[A-Z]{3}$/.test(k) && typeof v === 'number' && v > 0 && Number.isFinite(v)) rates[k] = v;
    if (Object.keys(rates).length < 3) return null;
    return { base, date: /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date : new Date(t).toISOString().slice(0, 10), rates, t, source: j.base_code ? 'er-api' : j.usd ? 'currency-api' : 'ecb' };
  }
  // amount in `from` as `to`; null when either is unknown or there are no rates
  function convert(amount, from, to, R) {
    const n = Number(amount);
    if (amount == null || !Number.isFinite(n)) return null;
    if (!to || !from || from === to) return n;
    if (!R || !R.rates || !R.rates[from] || !R.rates[to]) return null;
    return n / R.rates[from] * R.rates[to];
  }
  function digits(cur) { try { return new Intl.NumberFormat('en', { style: 'currency', currency: cur }).resolvedOptions().maximumFractionDigits; } catch { return 2; } }
  // a price, the way that currency writes it: whole store prices without .00; converted prices rounded to the currency's digits
  function format(amount, cur, { locale, whole = true } = {}) {
    const n = Number(amount);
    if (amount == null || !Number.isFinite(n)) return '';
    // 1.10.2: XXX = the store's currency could not be confirmed: the bare number, never a guessed symbol or conversion
    if (cur === 'XXX') return n.toLocaleString(locale || undefined, { maximumFractionDigits: 2 });
    const c = /^[A-Z]{3}$/.test(cur || '') ? cur : 'USD', d = digits(c);
    const frac = whole && Math.abs(n - Math.round(n)) < 1e-9 ? 0 : d;
    try { return new Intl.NumberFormat(locale || undefined, { style: 'currency', currency: c, minimumFractionDigits: frac, maximumFractionDigits: frac }).format(n); } catch { return c + ' ' + n.toFixed(frac); }
  }
  // what to show for a store price: { text, converted, original }; falls back to the store's own price when it cannot convert
  function display(amount, storeCur, want, R, opts = {}) {
    const cur = storeCur || 'USD';
    const original = format(amount, cur, opts);
    if (!original) return { text: '', converted: false, original: '' };
    const v = want && want !== cur && cur !== 'XXX' ? convert(amount, cur, want, R) : null;
    if (v == null) return { text: original, converted: false, original };
    return { text: format(v, want, { ...opts, whole: false }), converted: true, original, cur: want };
  }
  // the daily rates: load() and save(r) keep them (a file, localStorage), fetchJSON(url) asks the service
  function createRates({ fetchJSON, load, save, now = () => Date.now(), offline = false, fixed = null, sources = SOURCES }) {
    let cur = fixed || (() => { try { return parseRates(load && load(), 0) && load(); } catch { return null; } })() || null;
    let inflight = null;
    const get = () => cur;
    async function refresh(force = false) {
      if (fixed || offline) return cur;
      if (!force && cur && now() - (cur.t || 0) < DAY) return cur;
      if (inflight) return inflight;
      inflight = (async () => {
        // the full list first, then the ECB's for the currencies it has
        for (const u of sources) {
          let r = null;
          try { r = parseRates(await fetchJSON(u), now()); } catch {}
          if (r) { cur = r; try { save && save(r); } catch {} break; }
        }
        inflight = null;
        return cur;
      })();
      return inflight;
    }
    return { get, refresh };
  }
  return { tag, URL, FALLBACK, SOURCES, CODES, COMMON, CURRENCIES, pickerList, matches, symbolOf, defaultCurrency, resolve, parseRates, convert, format, display, createRates, nameOf, known, digits };
});
