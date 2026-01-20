import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import axios from 'axios';
import OpenAI from 'openai';

const app = express();
const PORT = Number(process.env.PORT) || 3002;
const allowedOrigins = (process.env.PROXY_ALLOWED_ORIGINS || '')
  .split(',')
  .map(origin => origin.trim())
  .filter(Boolean);

const corsOptions = {
  origin(origin, callback) {
    const isAllowed =
      !origin ||
      allowedOrigins.length === 0 ||
      allowedOrigins.includes('*') ||
      allowedOrigins.includes(origin);
    return isAllowed ? callback(null, true) : callback(new Error('Not allowed by CORS'));
  },
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
};

app.use(cors(corsOptions));
app.options('*', cors(corsOptions));
app.use(express.json({ limit: '1mb' }));

const openaiKey = process.env.OPENAI_API_KEY;
const openai = new OpenAI({ apiKey: openaiKey || 'dummy-key' });

const ensureField = (value, field, res) => {
  if (!value || !String(value).trim()) {
    res.status(400).json({ success: false, error: `Field "${field}" is required` });
    return false;
  }
  return true;
};

const logError = (scope, error) => {
  console.error(`❌ [${scope}] ${error.message}`);
  if (error.response) {
    console.error(`↳ Status: ${error.response.status}`);
    console.error(`↳ Data:`, error.response.data);
  }
};

const requireEnv = key => {
  const value = process.env[key];
  if (!value) throw new Error(`${key} is not configured`);
  return value;
};

const callSerpApi = async params => {
  const response = await axios.get('https://serpapi.com/search', {
    params: { api_key: requireEnv('SERPAPI_KEY'), ...params },
    timeout: 30000,
  });
  return response.data;
};

const callExa = async payload => {
  const response = await axios.post('https://api.exa.ai/search', payload, {
    headers: { 'x-api-key': requireEnv('EXA_API_KEY'), 'Content-Type': 'application/json' },
    timeout: 30000,
  });
  return response.data;
};

const buildResearchPrompt = (query, items, sourceLabel) => {
  const context = items
    .map((item, index) => {
      const highlights = item.highlights?.length ? `\nDestaques: ${item.highlights.join(' ')}` : '';
      return `[Fonte ${index + 1}] ${item.title}\nURL: ${item.url}\nResumo: ${item.summary || item.snippet}${highlights}`;
    })
    .join('\n\n');
  return `Você é um analista de pesquisa usando dados do ${sourceLabel}.
Pergunta: "${query}".
Responda em português, cite fontes com [n].

${context}`;
};

const askOpenAi = async (prompt, model, systemMessage) => {
  if (!openaiKey) throw new Error('OPENAI_API_KEY is not configured');
  const completion = await openai.chat.completions.create({
    model,
    temperature: 0.4,
    max_tokens: 1400,
    messages: [
      { role: 'system', content: systemMessage },
      { role: 'user', content: prompt },
    ],
  });
  return completion.choices[0].message.content;
};

const fetchGoogleContext = async query => {
  const data = await callSerpApi({ q: query, engine: 'google', hl: 'pt-br', gl: 'br', num: 8 });
  return (data.organic_results || []).map(result => ({
    title: result.title,
    url: result.link,
    summary: result.snippet,
    date: result.date,
  }));
};

const fetchExaContext = async query => {
  const data = await callExa({
    query,
    type: 'neural',
    numResults: 6,
    useAutoprompt: true,
    contents: {
      text: true,
      highlights: { numSentences: 2, highlightsPerUrl: 2 },
      summary: { query: 'Key takeaways' },
    },
  });
  return data.results || [];
};

const fetchLeadsFromMaps = async query => {
  const data = await callSerpApi({
    q: query,
    engine: 'google_maps',
    type: 'search',
    hl: 'pt-br',
    gl: 'br',
    num: 20,
  });
  return (data.local_results || []).map(place => ({
    title: place.title,
    phone: place.phone,
    url: place.website || place.links?.website,
    address: place.address,
    snippet: `Avaliação ${place.rating || 'N/A'} (${place.reviews || 0} reviews). ${place.type || ''}`,
  }));
};

const buildLeadPrompt = (query, leads) => {
  const rows = leads
    .map((lead, index) => `| ${lead.title} | ${lead.phone || ''} | ${lead.url || ''} | ${lead.address || ''} |`)
    .join('\n');
  return `Você ajuda a montar listas de leads.
Busca: "${query}".
Monte uma tabela Markdown com as colunas Nome, Telefone, Site, Endereço.

${rows}`;
};

app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'pesquisas-proxy' }));

app.get('/api/serpapi/search', async (req, res) => {
  if (!ensureField(req.query.q, 'q', res)) return;
  try {
    const data = await callSerpApi(req.query);
    res.json(data);
  } catch (error) {
    logError('SerpAPI', error);
    res.status(500).json({ success: false, error: 'Erro ao consultar SerpAPI' });
  }
});

app.post('/api/exa/search', async (req, res) => {
  if (!ensureField(req.body.query, 'query', res)) return;
  try {
    const data = await callExa(req.body);
    res.json(data);
  } catch (error) {
    logError('Exa', error);
    res.status(500).json({ success: false, error: 'Erro ao consultar Exa.ai', details: error.response?.data });
  }
});

app.post('/api/ai/search', async (req, res) => {
  const { query, model = 'gpt-4o-mini', source = 'exa' } = req.body;
  if (!ensureField(query, 'query', res)) return;
  try {
    const items = source === 'google' ? await fetchGoogleContext(query) : await fetchExaContext(query);
    const prompt = buildResearchPrompt(query, items, source === 'google' ? 'Google' : 'Exa');
    const answer = await askOpenAi(prompt, model, 'Você é um analista de pesquisa orientado a dados.');
    res.json({ success: true, answer, sources: items });
  } catch (error) {
    logError('AI Search', error);
    res.status(500).json({ success: false, error: 'Erro ao gerar resposta', details: error.message });
  }
});

app.post('/api/google-ai/search', async (req, res) => {
  const { query, model = 'gpt-4o-mini' } = req.body;
  if (!ensureField(query, 'query', res)) return;
  try {
    const leads = await fetchLeadsFromMaps(query);
    const prompt = buildLeadPrompt(query, leads);
    const answer = await askOpenAi(prompt, model, 'Você organiza listas de leads focando em contatos úteis.');
    res.json({ success: true, answer, sources: leads });
  } catch (error) {
    logError('Google AI Mode', error);
    res.status(500).json({ success: false, error: 'Erro ao gerar leads', details: error.message });
  }
});

app.listen(PORT, () => {
  console.log(`🚀 Pesquisas proxy on http://localhost:${PORT}`);
});
