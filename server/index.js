import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { runPitchEvaluation, runPitchRedebate } from './services/evaluator.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '.env') });

const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'evaluations.json');

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));

async function readEvaluations() {
  try {
    const raw = await fs.readFile(DATA_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    if (err.code === 'ENOENT') {
      await fs.mkdir(DATA_DIR, { recursive: true });
      await fs.writeFile(DATA_FILE, '[]', 'utf-8');
      return [];
    }
    throw err;
  }
}

async function writeEvaluations(items) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(DATA_FILE, JSON.stringify(items, null, 2), 'utf-8');
}

// Get all evaluations (starts completely empty [] until user submits an idea)
app.get('/api/evaluations', async (_req, res) => {
  try {
    const evaluations = await readEvaluations();
    res.json({ evaluations });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Submit a new startup idea for 3-agent evaluation
app.post('/api/evaluations', async (req, res) => {
  const { name, tagline, pitch } = req.body || {};

  if (!name?.trim() || !tagline?.trim() || !pitch?.trim()) {
    return res.status(400).json({
      error: 'Startup name, one-line pitch, and detailed idea description are required.',
    });
  }

  try {
    const evaluation = await runPitchEvaluation({ name, tagline, pitch });
    const evaluations = await readEvaluations();
    evaluations.push(evaluation);
    await writeEvaluations(evaluations);

    res.status(201).json({ evaluation, evaluations });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Re-debate an existing evaluation with market report + founder POV
app.post('/api/evaluations/:id/redebate', async (req, res) => {
  const { founderPov, marketReport = null, evidenceReport = null, includeMarketReport = true } =
    req.body || {};

  if (!founderPov?.trim()) {
    return res.status(400).json({
      error: 'Please state your point of view on why this idea is worth building.',
    });
  }

  try {
    const evaluations = await readEvaluations();
    const index = evaluations.findIndex((item) => item.id === req.params.id);
    if (index === -1) {
      return res.status(404).json({ error: 'Evaluation not found.' });
    }

    const updated = await runPitchRedebate(evaluations[index], {
      founderPov,
      marketReport,
      evidenceReport,
      includeMarketReport,
    });
    evaluations[index] = updated;
    await writeEvaluations(evaluations);

    res.json({ evaluation: updated, evaluations });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Save a generated sequential summary onto an existing evaluation
app.patch('/api/evaluations/:id/summary', async (req, res) => {
  const { sequentialSummary } = req.body || {};
  if (!sequentialSummary) {
    return res.status(400).json({ error: 'sequentialSummary is required.' });
  }
  try {
    const evaluations = await readEvaluations();
    const index = evaluations.findIndex((item) => item.id === req.params.id);
    if (index === -1) {
      return res.status(404).json({ error: 'Evaluation not found.' });
    }
    evaluations[index] = { ...evaluations[index], sequentialSummary };
    await writeEvaluations(evaluations);
    res.json({ evaluation: evaluations[index], evaluations });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete a specific evaluation
app.delete('/api/evaluations/:id', async (req, res) => {
  try {
    const evaluations = await readEvaluations();
    const filtered = evaluations.filter((item) => item.id !== req.params.id);
    await writeEvaluations(filtered);
    res.json({ evaluations: filtered });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`RoastMyPitch API listening on http://localhost:${PORT}`);
});
