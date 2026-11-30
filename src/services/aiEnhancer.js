const fs = require('fs');
const db = require('../db');

/**
 * Optional external AI Vision pre-analysis.
 * Checks enabled providers in `ai_api_configs` (OpenAI / Gemini) and falls back cleanly
 * to the built-in OpenCV + Potrace AI Line Engine when external keys are absent.
 */
async function analyzeImageWithAI(imagePath, options) {
  const configs = await db.query(
    'SELECT * FROM ai_api_configs WHERE is_enabled = 1 ORDER BY priority ASC'
  );

  for (const cfg of configs) {
    if (cfg.provider === 'local_opencv_potrace' || !cfg.api_key_encrypted) continue;

    const apiKey = cfg.api_key_encrypted.trim();
    if (!apiKey) continue;

    if (cfg.provider === 'openai_vision' && typeof fetch === 'function') {
      try {
        const b64 = fs.readFileSync(imagePath).toString('base64');
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        const resp = await fetch(cfg.api_endpoint || 'https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model: cfg.model_name || 'gpt-4o-mini',
            max_tokens: 120,
            messages: [
              {
                role: 'user',
                content: [
                  {
                    type: 'text',
                    text: 'Classify this image for vector line tracing. Reply JSON only: {"subject":"object|portrait|icon|sketch|scene","complexity":"low|medium|high"}',
                  },
                  { type: 'image_url', image_url: { url: `data:image/png;base64,${b64}` } },
                ],
              },
            ],
          }),
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (resp.ok) {
          const data = await resp.json();
          const text = data.choices?.[0]?.message?.content || '';
          const match = text.match(/\{[\s\S]*\}/);
          if (match) {
            const parsed = JSON.parse(match[0]);
            return { provider: 'openai_vision', analysis: parsed, recommendedOverrides: {} };
          }
        }
      } catch {
        // Non-blocking: continue to local OpenCV + Potrace
      }
    }

    if (cfg.provider === 'gemini_vision' && typeof fetch === 'function') {
      try {
        const b64 = fs.readFileSync(imagePath).toString('base64');
        const model = cfg.model_name || 'gemini-2.0-flash';
        const base = (cfg.api_endpoint || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/$/, '');
        const url = `${base}/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        const resp = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: 'Classify image for line tracing JSON only: {"subject":"icon|photo|sketch","contrast":"low|high"}' },
                  { inlineData: { mimeType: 'image/png', data: b64 } },
                ],
              },
            ],
          }),
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (resp.ok) {
          const data = await resp.json();
          const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
          const match = text.match(/\{[\s\S]*\}/);
          if (match) {
            return { provider: 'gemini_vision', analysis: JSON.parse(match[0]), recommendedOverrides: {} };
          }
        }
      } catch {
        // Non-blocking fallback
      }
    }
  }

  return {
    provider: 'local_opencv_potrace',
    analysis: { style: options.style || 'stock_line' },
    recommendedOverrides: {},
  };
}

module.exports = { analyzeImageWithAI };
