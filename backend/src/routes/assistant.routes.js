import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../config/env.js';
import { ask, assistantEnabled, clearHistory, getHistory } from '../assistant/assistant.service.js';
import { validate } from '../middlewares/validate.js';

const router = Router();

// Each question costs DeepSeek tokens: cap it per teacher.
const askLimiter = rateLimit({
  windowMs: 5 * 60_000,
  limit: 30,
  keyGenerator: (req) => `teacher:${req.user.id}`,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Trop de questions, réessayez dans quelques minutes.' },
});

// GET /api/assistant/status — lets the UI hide the assistant when it is off
router.get('/status', (_req, res) => {
  res.json({ enabled: assistantEnabled(), model: assistantEnabled() ? env.DEEPSEEK_MODEL : null });
});

// GET /api/assistant/history — the teacher's conversation
router.get('/history', async (req, res) => {
  res.json(await getHistory(req.user));
});

// DELETE /api/assistant/history — start a new conversation
router.delete('/history', async (req, res) => {
  await clearHistory(req.user);
  res.status(204).end();
});

// POST /api/assistant/chat { message } → { reply, attachments: [{ type: 'pdf', url, label }] }
router.post(
  '/chat',
  askLimiter,
  validate({ body: z.object({ message: z.string().trim().min(1).max(2000) }) }),
  async (req, res) => {
    res.json(await ask(req.user, req.valid.body.message));
  },
);

export default router;
