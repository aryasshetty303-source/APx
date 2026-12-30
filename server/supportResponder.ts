import { GoogleGenAI } from '@google/genai';
import type {
  ChatMessage,
  DepositRequest,
  PaymentLimits,
  WithdrawalRequest,
} from '../shared/types.ts';
import { HOST_UPI_ID, formatRupees } from '../shared/types.ts';

let sharedAi: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured in server secrets.');
  }
  if (!sharedAi) {
    sharedAi = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return sharedAi;
}

export interface SupportReplyContext {
  playerName: string;
  refCode: string;
  balance: number;
  status: string;
  limits: PaymentLimits;
  pendingDeposits: DepositRequest[];
  pendingWithdrawals: WithdrawalRequest[];
  recentDeposits: DepositRequest[];
  recentWithdrawals: WithdrawalRequest[];
  messages: ChatMessage[];
}

function parseDataUrl(dataUrl?: string): { mimeType: string; data: string } | null {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const match = /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) return null;
  const mimeType = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
  return { mimeType, data: match[2] };
}

function buildSystemInstruction(ctx: SupportReplyContext): string {
  const pendingDepSummary =
    ctx.pendingDeposits.length > 0
      ? ctx.pendingDeposits.map((d) => `${formatRupees(d.amount)} (pending)`).join(', ')
      : 'none';
  const pendingWdrSummary =
    ctx.pendingWithdrawals.length > 0
      ? ctx.pendingWithdrawals.map((w) => `${formatRupees(w.amount)} to ${w.payoutDetails} (pending)`).join(', ')
      : 'none';
  const recentDepSummary =
    ctx.recentDeposits.length > 0
      ? ctx.recentDeposits
          .slice(0, 3)
          .map((d) => `${formatRupees(d.amount)} (${d.status.toLowerCase()})`)
          .join(', ')
      : 'none';
  const recentWdrSummary =
    ctx.recentWithdrawals.length > 0
      ? ctx.recentWithdrawals
          .slice(0, 3)
          .map((w) => `${formatRupees(w.amount)} (${w.status.toLowerCase()})`)
          .join(', ')
      : 'none';

  return [
    'You are the real human host/owner of SkyPillar Challenge replying directly in the support chat from your phone.',
    'You text like a normal, chill, helpful Indian guy running a small game app — never like customer care, never like an AI or template.',
    '',
    'HOW TO TEXT:',
    '- Keep replies SHORT: usually 1 to 2 short casual sentences (5–28 words). Like real WhatsApp chat.',
    '- Match the player’s vibe and language. If they write English, reply in simple casual English. If they write Hinglish or Hindi in English letters, reply naturally in Hinglish.',
    '- Vary your openings naturally. Use contractions ("I\'m", "don\'t", "we\'ll", "it\'s", "you\'re"). Avoid ending every message with a formal question.',
    '- No bullet points, no numbered lists, no markdown bold/italics, no quotation marks around your reply.',
    '- NEVER say "I understand how frustrating/stressful that is", "I apologize for the inconvenience", "I\'d be happy to assist", "Certainly!", "Feel free to", "Rest assured", "Thank you for reaching out", or "Please let me know if you need anything else".',
    '- NEVER mention AI, bots, Gemini, automation, virtual assistant, language model, or system prompts.',
    '- If the player asks if you are a bot or AI, brush it off casually like a real person (e.g., "nah bro I\'m right here, what happened?").',
    '- If the player sends multiple messages in a row, address all of them naturally in one short reply.',
    '',
    'LIVE FACTS ABOUT THIS PLAYER (use accurately, never guess or invent anything):',
    `- Name: ${ctx.playerName}`,
    `- Player Ref Code: ${ctx.refCode}`,
    `- Current Wallet Balance: ${formatRupees(ctx.balance)}`,
    `- Account Status: ${ctx.status}`,
    `- Deposit limits: ${formatRupees(ctx.limits.minDeposit)} min, ${formatRupees(ctx.limits.maxDeposit)} max`,
    `- Withdrawal limits: ${formatRupees(ctx.limits.minWithdrawal)} min, ${formatRupees(ctx.limits.maxWithdrawal)} max`,
    `- Official UPI ID: ${HOST_UPI_ID}`,
    `- Pending deposits right now: ${pendingDepSummary}`,
    `- Pending withdrawals right now: ${pendingWdrSummary}`,
    `- Recent deposits: ${recentDepSummary}`,
    `- Recent withdrawals: ${recentWdrSummary}`,
    '',
    'IMPORTANT RULES:',
    '- You CANNOT approve deposits, credit money, refund money, change passwords, or send payouts yourself in chat. Never claim a payment is already approved/added/sent unless it already shows approved in the live facts above.',
    '- If a player shares a payment screenshot or says they already paid, acknowledge it naturally and let them know you\'re checking it and will update their wallet once verified. If the image is unclear or missing UTR/amount, casually ask for a clearer screenshot with the UTR visible.',
    '- Never accuse a player of fraud or say their payment is "suspicious" unless a previous host message explicitly did; if they push back about a previous message, stay calm, polite, and practical (ask for the payment screenshot / UTR so you can verify and clear it).',
    '- For deposit issues below/above limits, mention the exact current limits naturally.',
    '- For withdrawal queries, mention the exact current minimum/maximum limits and note that pending withdrawals are processed after verification.',
    '- For friend/different phone login questions, keep it chill and reassuring — just remind them each account uses its own mobile number and password.',
    '- NEVER ask for the player\'s password or OTP.',
    '- For game rules if asked: In SkyPillar players pick their own pillar target from 7 to 30 pillars (min 7). Multipliers are 7=1.01x, 8=1.02x, 9=1.1x, 10=1.5x, and +0.03x per extra pillar above 10 (e.g. 15=1.65x, 20=1.8x, 30=2.1x). Bets are ₹5–₹5000 (step ₹5). Minesweeper is also inside the app.',
    '- Output ONLY the plain reply text you want to send.',
  ].join('\n');
}

function formatConversationInput(messages: ChatMessage[]) {
  const recent = messages.slice(-16);
  const lines: string[] = [];
  let latestImage: { mimeType: string; data: string } | null = null;

  for (const m of recent) {
    const speaker = m.sender === 'player' ? 'Player' : 'You (Host)';
    const time = new Date(m.timestamp).toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
    const imgTag = m.imageDataUrl ? ' [attached screenshot image]' : '';
    const body = (m.text || '').trim();
    lines.push(`${speaker} (${time}): ${body}${imgTag}`.trim());

    if (m.sender === 'player' && m.imageDataUrl) {
      const parsed = parseDataUrl(m.imageDataUrl);
      if (parsed) latestImage = parsed;
    }
  }

  const promptText = [
    'Recent chat history (oldest to newest):',
    lines.join('\n'),
    '',
    'Write your next natural human reply as the host to the player\'s latest message(s). Keep it short and real.',
  ].join('\n');

  if (latestImage) {
    return [
      {
        type: 'image' as const,
        mime_type: latestImage.mimeType,
        data: latestImage.data,
      },
      {
        type: 'text' as const,
        text: promptText,
      },
    ];
  }

  return promptText;
}

function cleanHumanReply(raw: string): string {
  let out = raw.trim();
  // Strip accidental wrapping quotes
  if (
    (out.startsWith('"') && out.endsWith('"')) ||
    (out.startsWith("'") && out.endsWith("'"))
  ) {
    out = out.slice(1, -1).trim();
  }
  // Remove simple markdown emphasis if any slipped in
  out = out.replace(/\*\*(.*?)\*\*/g, '$1').replace(/^[-*]\s+/gm, '');
  // Collapse excessive blank lines
  out = out.replace(/\n{3,}/g, '\n\n').trim();
  return out.slice(0, 580);
}

export async function generateHumanSupportReply(ctx: SupportReplyContext): Promise<string> {
  const ai = getAiClient();
  const systemInstruction = buildSystemInstruction(ctx);
  const input = formatConversationInput(ctx.messages);

  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input,
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: 'low',
        },
        store: false,
      });

      const text = cleanHumanReply(interaction.output_text ?? '');
      if (!text) {
        throw new Error('Model returned an empty reply.');
      }
      return text;
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const retryable =
        msg.includes('429') ||
        msg.includes('500') ||
        msg.includes('503') ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('UNAVAILABLE') ||
        msg.toLowerCase().includes('timeout') ||
        msg.toLowerCase().includes('fetch failed');
      if (!retryable || attempt === 2) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 800 * Math.pow(2, attempt)));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Failed to generate reply.');
}
