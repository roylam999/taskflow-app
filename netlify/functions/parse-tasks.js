export async function handler(event) {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: "Method Not Allowed" };
  }

  try {
    const { text, categories, currentDateTime, pin } = JSON.parse(event.body || "{}");

    if (process.env.APP_PIN && String(pin || "") !== String(process.env.APP_PIN)) {
      return {
        statusCode: 401,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ error: "PIN 碼錯誤或未授權" })
      };
    }

    const inputText = String(text || "").trim();
    if (!inputText) {
      return {
        statusCode: 400,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ error: "請輸入待辦內容" })
      };
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return {
        statusCode: 500,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ error: "伺服器尚未設定 GEMINI_API_KEY" })
      };
    }

    const tags = Array.isArray(categories) && categories.length
      ? categories.join(",")
      : "家庭,工作,購物,其他";

    const nowStr = currentDateTime || new Date().toISOString();
    const prompt =
      `Now:${nowStr} Tags:[${tags}] ` +
      `Split into JSON array [{title,tag,priority(high|medium|low),dueDate(YYYY-MM-DD|""),note}]. ` +
      `Use Traditional Chinese (HK). Text:${inputText}`;

    const endpoint =
      "https://aiplatform.googleapis.com/v1/publishers/google/models/gemini-2.5-flash:generateContent?key=" +
      encodeURIComponent(apiKey);

    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(12000),
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          responseSchema: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                title: { type: "STRING" },
                tag: { type: "STRING" },
                priority: { type: "STRING", enum: ["high", "medium", "low"] },
                dueDate: { type: "STRING" },
                note: { type: "STRING" }
              },
              required: ["title", "tag", "priority", "dueDate", "note"]
            }
          }
        }
      })
    });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data?.error?.message || "Gemini Platform API 呼叫失敗");
    }

    const rawJson = data?.candidates?.[0]?.content?.parts?.[0]?.text || "[]";
    const parsed = JSON.parse(rawJson);

    return {
      statusCode: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Array.isArray(parsed) ? parsed : [])
    };
  } catch (err) {
    const isTimeout = err?.name === "TimeoutError" || err?.name === "AbortError";
    return {
      statusCode: isTimeout ? 504 : 500,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ error: isTimeout ? "AI 拆解逾時（12秒）" : (err?.message || "解析發生錯誤") })
    };
  }
}
