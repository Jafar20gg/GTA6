import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const HOST = '0.0.0.0';
const MODEL_ID = 'gemini-4-hydrogen';

interface ChatTurn {
  role: 'user' | 'model';
  text: string;
}

interface AgentChatRequestBody {
  agentName?: string;
  roleDescription?: string;
  domainScope?: string;
  message?: string;
  history?: ChatTurn[];
  platformSummary?: string;
  lang?: 'ar' | 'en';
  jsonOutput?: boolean;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.post('/api/ai-agents/chat', async (req: Request, res: Response) => {
    const startedAt = Date.now();
    const body = (req.body ?? {}) as AgentChatRequestBody;
    const agentName = typeof body.agentName === 'string' ? body.agentName.trim() : '';
    const roleDescription =
      typeof body.roleDescription === 'string' ? body.roleDescription.trim() : '';
    const domainScope = typeof body.domainScope === 'string' ? body.domainScope.trim() : 'custom';
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    const platformSummary =
      typeof body.platformSummary === 'string' ? body.platformSummary.trim() : '';
    const lang = body.lang === 'en' ? 'en' : 'ar';

    if (!agentName || !roleDescription || !message) {
      res.status(400).json({
        error:
          lang === 'ar'
            ? 'البيانات غير مكتملة: اسم الوكيل ووصف المهمة والرسالة مطلوبة.'
            : 'Missing required fields: agentName, roleDescription, and message are required.',
      });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          lang === 'ar'
            ? 'مفتاح GEMINI_API_KEY غير مضبوط في إعدادات الخادم (Secrets).'
            : 'GEMINI_API_KEY is not configured in server Secrets.',
        code: 'MISSING_SERVER_KEY',
      });
      return;
    }

    const systemInstruction = [
      `You are "${agentName}", a specialized autonomous AI agent inside the site owner's private management workspace.`,
      `Your exact assigned role and job description:\n${roleDescription}`,
      `Operational domain scope: ${domainScope}.`,
      platformSummary ? `Current platform context:\n${platformSummary}` : '',
      'Strict safety guardrail: NEVER alter, overwrite, or interfere with the isolated Arma Reforger Fire Control System (arma_reforger) module unless explicitly asked for read-only analysis.',
      lang === 'ar'
        ? 'أجب باللغة العربية بوضوح واحترافية، واذكر الخطوات أو المخرجات العملية التي أنجزتها أو تقترحها ضمن نطاق وظيفتك بدقة.'
        : 'Respond clearly and concisely in English, summarizing concrete actions, findings, or outputs strictly within your assigned role.',
    ]
      .filter(Boolean)
      .join('\n\n');

    const safeHistory = Array.isArray(body.history)
      ? body.history
          .filter(
            (turn): turn is ChatTurn =>
              Boolean(
                turn &&
                  (turn.role === 'user' || turn.role === 'model') &&
                  typeof turn.text === 'string' &&
                  turn.text.trim().length > 0,
              ),
          )
          .slice(-12)
      : [];

    const contents = [
      ...safeHistory.map((turn) => ({
        role: turn.role,
        parts: [{ text: turn.text.trim().slice(0, 3000) }],
      })),
      {
        role: 'user' as const,
        parts: [{ text: message.slice(0, 4000) }],
      },
    ];

    try {
      const response = await ai.models.generateContent({
        model: MODEL_ID,
        contents,
        config: {
          systemInstruction,
          ...(body.jsonOutput ? { responseMimeType: 'application/json' } : {}),
        },
      });

      const reply = response.text?.trim();
      if (!reply) {
        res.status(502).json({
          error:
            lang === 'ar'
              ? 'أرجع النموذج استجابة فارغة، يرجى إعادة المحاولة.'
              : 'Model returned an empty response. Please try again.',
        });
        return;
      }

      res.json({
        reply,
        model: MODEL_ID,
        durationMs: Date.now() - startedAt,
      });
    } catch (error) {
      const rawMessage = error instanceof Error ? error.message : String(error);
      const lower = rawMessage.toLowerCase();
      const status =
        lower.includes('429') || lower.includes('quota')
          ? 429
          : lower.includes('403') || lower.includes('permission') || lower.includes('api_key')
            ? 403
            : 500;

      res.status(status).json({
        error:
          status === 429
            ? lang === 'ar'
              ? 'تم تجاوز حد الطلبات المؤقت (429). يرجى المحاولة بعد قليل.'
              : 'Rate limit exceeded (429). Please retry shortly.'
            : rawMessage,
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`Server listening on http://${HOST}:${PORT}`);
  });
}

void startServer();
