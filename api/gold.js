/* Función de Vercel: trae velas del oro o del Nasdaq desde Yahoo Finance y las devuelve como JSON.
   Ejemplos: /api/gold?symbol=GC=F  (1 hora, 1 año)   /api/gold?symbol=GC=F&interval=15m&range=1mo   /api/gold?symbol=^NDX&interval=1d&range=10y
   Yahoo no es una API oficial: si algún día cambia, la app sigue funcionando con datos simulados o con un CSV propio. */
const SYMBOLS = ['GC=F', 'XAUUSD=X', '^NDX', 'NQ=F', 'GLD'];
const RANGES = { '15m': ['5d', '1mo'], '1h': ['3mo', '6mo', '1y', '2y'], '1d': ['5y', '10y', '20y', 'max'] };

module.exports = async function handler(req, res) {
  try {
    const q = req.query || {};
    const symbol = SYMBOLS.includes(q.symbol) ? q.symbol : 'GC=F';
    const interval = q.interval === '1d' ? '1d' : (q.interval === '15m' ? '15m' : '1h');
    const range = RANGES[interval].includes(q.range) ? q.range : (interval === '1d' ? '10y' : (interval === '15m' ? '1mo' : '1y'));
    const url = 'https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(symbol) +
      '?interval=' + interval + '&range=' + range + '&includePrePost=false';
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; TradingPasoAPaso/1.0)', Accept: 'application/json' } });
    if (!r.ok) throw new Error('Yahoo respondió ' + r.status);
    const j = await r.json();
    const d = j && j.chart && j.chart.result && j.chart.result[0];
    if (!d || !d.timestamp || !d.indicators || !d.indicators.quote || !d.indicators.quote[0]) throw new Error('Sin datos para ' + symbol);
    const qt = d.indicators.quote[0], out = [];
    for (let i = 0; i < d.timestamp.length; i++) {
      const o = qt.open[i], h = qt.high[i], l = qt.low[i], c = qt.close[i];
      if ([o, h, l, c].every((x) => typeof x === 'number' && isFinite(x)) && h >= l) out.push({ t: d.timestamp[i] * 1000, o, h, l, c });
    }
    if (out.length < (interval === '1d' ? 100 : (interval === '15m' ? 300 : 200))) throw new Error('Llegaron muy pocas velas (' + out.length + ')');
    /* ¿la última vela diaria sigue en formación? (el mercado todavía no cerró la rueda de hoy) */
    let partial = false;
    const reg = d.meta && d.meta.currentTradingPeriod && d.meta.currentTradingPeriod.regular;
    if (interval === '1d' && reg && typeof reg.end === 'number') {
      const nowS = Date.now() / 1000, lastS = d.timestamp[d.timestamp.length - 1];
      partial = nowS < reg.end && lastS >= reg.start - 3600;
    }
    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
    res.status(200).json({ symbol, interval, range, partial, fetchedAt: Date.now(), candles: out });
  } catch (e) {
    res.status(502).json({ error: String((e && e.message) || e) });
  }
};
