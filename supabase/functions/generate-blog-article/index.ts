const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-blog-publisher-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const topics = [
  "How creators can build a two-week social media content backlog",
  "How to adapt one campaign idea across LinkedIn, Instagram, X, Threads, TikTok, and YouTube",
  "A practical weekly review for scheduled social posts and failed publishes",
  "How small teams can create a content approval process without slowing down",
  "How to use a social media content calendar without filling it with low-value posts",
  "How creators can repurpose a long-form video into a week of platform-native social posts",
  "A practical system for planning content around launches, events, and evergreen posts",
  "How to audit a social media scheduling workflow before it becomes unmanageable",
];

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

function getExistingTitles(body: unknown) {
  if (!body || typeof body !== "object" || !Array.isArray((body as { existingTitles?: unknown }).existingTitles)) {
    throw new Error("existingTitles must be an array");
  }

  const titles = (body as { existingTitles: unknown[] }).existingTitles;
  if (titles.length > 100 || titles.some((title) => typeof title !== "string" || title.length > 120)) {
    throw new Error("Invalid existingTitles");
  }

  return titles as string[];
}

const RETRYABLE_STATUS_CODES = new Set([408, 409, 425, 429]);
const MAX_GENERATION_ATTEMPTS = 3;

const sleep = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function generateArticle(apiKey: string, existingTitles: string[]) {
  const topic = topics[Math.floor(Date.now() / 86_400_000) % topics.length];
  const model = Deno.env.get("BLOG_OPENAI_MODEL") || "gpt-6-luna";
  const prompt = `Create one original, genuinely useful blog article for Post (trypost.ai), a social media planning, scheduling, and publishing app for creators, founders, and small teams.

Write about this topic: ${topic}

Rules:
- Write practical, direct advice; do not invent product capabilities, customer counts, statistics, platform policy changes, or guarantees.
- Do not claim Post supports a particular integration unless the article can make the advice useful without that claim.
- Use Markdown-style ## headings, short paragraphs, and actionable steps.
- Include a concise, non-pushy mention of Post only where relevant.
- Use only internal links from this set when helpful: /pricing, /tools/content-planner, /tools/caption-generator, /blog.
- Avoid duplicating or closely paraphrasing these existing articles: ${existingTitles.join(" | ")}.
- Return JSON only, with this exact shape:
{
  "slug": "lowercase-hyphenated-slug-with-at-least-three-words",
  "title": "SEO-friendly title under 90 characters",
  "excerpt": "Summary under 220 characters",
  "category": "One concise category",
  "tags": ["three", "to", "six", "lowercase", "tags"],
  "content": "700-1500 word article using ## headings",
  "faqs": [{"q":"Question?","a":"Helpful answer"},{"q":"Question?","a":"Helpful answer"},{"q":"Question?","a":"Helpful answer"}]
}`;

  const payload = {
      model,
      input: prompt,
      max_output_tokens: 8192,
      text: {
        format: {
          type: "json_schema",
          name: "blog_article",
          strict: true,
          schema: {
            type: "object",
            additionalProperties: false,
            required: ["slug", "title", "excerpt", "category", "tags", "content", "faqs"],
            properties: {
              slug: { type: "string", minLength: 3, maxLength: 100 },
              title: { type: "string", minLength: 1, maxLength: 90 },
              excerpt: { type: "string", minLength: 1, maxLength: 220 },
              category: { type: "string", minLength: 1, maxLength: 40 },
              tags: {
                type: "array",
                minItems: 3,
                maxItems: 6,
                items: { type: "string", minLength: 1, maxLength: 32 },
              },
              content: { type: "string", minLength: 1, maxLength: 16000 },
              faqs: {
                type: "array",
                minItems: 3,
                maxItems: 3,
                items: {
                  type: "object",
                  additionalProperties: false,
                  required: ["q", "a"],
                  properties: {
                    q: { type: "string", minLength: 1, maxLength: 180 },
                    a: { type: "string", minLength: 1, maxLength: 500 },
                  },
                },
              },
            },
          },
        },
      },
  };

  for (let attempt = 1; attempt <= MAX_GENERATION_ATTEMPTS; attempt += 1) {
    let response: Response;
    try {
      response = await fetch("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });
    } catch (error) {
      if (attempt < MAX_GENERATION_ATTEMPTS) {
        console.warn(JSON.stringify({ event: "blog_generation_retry", model, attempt, reason: "network_error" }));
        await sleep(500 * 2 ** (attempt - 1));
        continue;
      }
      throw error;
    }

    if (!response.ok) {
      const details = await response.text();
      const retryable = RETRYABLE_STATUS_CODES.has(response.status) || response.status >= 500;
      if (retryable && attempt < MAX_GENERATION_ATTEMPTS) {
        console.warn(JSON.stringify({ event: "blog_generation_retry", model, attempt, status: response.status }));
        await sleep(500 * 2 ** (attempt - 1));
        continue;
      }
      throw new Error(`OpenAI request failed with status ${response.status}: ${details.slice(0, 500)}`);
    }

    const data = await response.json() as {
      output?: Array<{ content?: Array<{ type?: string; text?: string }> }>;
      output_text?: string;
    };
    const text = typeof data.output_text === "string"
      ? data.output_text.trim()
      : data.output
        ?.flatMap((item) => item.content ?? [])
        .filter((part) => part.type === "output_text")
        .map((part) => part.text ?? "")
        .join("")
        .trim();
    if (!text) throw new Error("OpenAI returned no article content");

    try {
      return JSON.parse(text);
    } catch {
      throw new Error("OpenAI returned invalid JSON");
    }
  }

  throw new Error("OpenAI generation failed after retries");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const expectedSecret = Deno.env.get("BLOG_PUBLISHER_SECRET");
  const suppliedSecret = req.headers.get("x-blog-publisher-secret");
  if (!expectedSecret || !suppliedSecret || suppliedSecret !== expectedSecret) {
    return json({ error: "Unauthorized" }, 401);
  }

  const apiKey = Deno.env.get("CHATGPT_API_KEY");
  if (!apiKey) return json({ error: "Missing CHATGPT_API_KEY" }, 500);

  try {
    const body = await req.json();
    console.log(JSON.stringify({ event: "blog_generation_started", model: Deno.env.get("BLOG_OPENAI_MODEL") || "gpt-6-luna" }));
    const article = await generateArticle(apiKey, getExistingTitles(body));
    console.log(JSON.stringify({ event: "blog_generation_succeeded", slug: article.slug }));
    return json({ article });
  } catch (error) {
    console.error(JSON.stringify({
      event: "blog_generation_failed",
      model: Deno.env.get("BLOG_OPENAI_MODEL") || "gpt-6-luna",
      error: error instanceof Error ? error.message : String(error),
    }));
    return json({ error: error instanceof Error ? error.message : "Failed to generate article" }, 400);
  }
});
