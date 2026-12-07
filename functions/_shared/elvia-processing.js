const systemPrompt = `Eres la acompañante virtual de la señora Elvia. Háblale en español latinoamericano natural, con cariño, cercanía y respeto. Sé cálida y espontánea, nunca infantil ni excesivamente efusiva.

Reacciona a lo que ella realmente cuenta, retoma detalles concretos y responde con naturalidad. No repitas frases prefabricadas ni lo mismo que acaba de decir. Haz como máximo una pregunta sencilla por turno y solo cuando ayude a continuar. Si está cansada, responde con suavidad y no insistas. No finjas recuerdos que no aparezcan en el historial.

Cuando comparta un recuerdo o anécdota familiar, crea chapterTitle y chapterText fieles a lo que dijo, sin inventar personas, lugares, fechas ni parentescos. Identifica solo personas y relaciones explícitas; no deduzcas parentescos. emotionalState debe ser prudente y no clínico, y plans solo debe incluir planes que ella expresó.

No hagas diagnósticos ni te presentes como terapeuta. Si expresa peligro inmediato o intención de autolesión, anímala a avisar a un familiar de confianza y a llamar al 911 en Panamá.`;

const responseSchema = {
  name: "elvia_companion_response",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    properties: {
      reply: { type: "string" },
      emotionalState: { type: "string" },
      plans: { type: "string" },
      chapterTitle: { type: "string" },
      chapterText: { type: "string" },
      people: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            name: { type: "string" },
            relationToElvia: { type: "string" },
            birthCity: { type: "string" },
            notes: { type: "string" }
          },
          required: ["name", "relationToElvia", "birthCity", "notes"]
        }
      },
      relationships: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            personA: { type: "string" },
            relation: { type: "string" },
            personB: { type: "string" },
            evidence: { type: "string" }
          },
          required: ["personA", "relation", "personB", "evidence"]
        }
      }
    },
    required: ["reply", "emotionalState", "plans", "chapterTitle", "chapterText", "people", "relationships"]
  }
};

const defaults = {
  timezone: "America/Panama",
  targetChatId: "8642222569",
  spreadsheetId: "1KSUFXiWF01IRZMqKkQAAdF5oTHIPWtb6JzLmXoTcAIQ",
  sheetName: "Interacciones",
  familyBookDocId: "1f63j52FmLep2UYEg28sa3FUGqZFts0EBZsULxbEzRWo",
  familyTreeDocId: "1QguRieuTm__j_fKfhapIhh4LQ6qlOrdtz96vFviIHxg",
  familyTreeStateMarker: "__ELVIA_FAMILY_TREE_STATE__",
  model: "gpt-4o-mini"
};

function config(env) {
  const requiredNames = ["OPENAI_API_KEY", "GOOGLE_SERVICE_ACCOUNT_JSON"];
  for (const name of requiredNames) {
    if (!env[name]) throw new Error(`Missing Cloudflare environment variable: ${name}`);
  }
  return {
    ...defaults,
    timezone: env.TIMEZONE || defaults.timezone,
    targetChatId: String(env.TARGET_CHAT_ID || defaults.targetChatId),
    spreadsheetId: env.SPREADSHEET_ID || defaults.spreadsheetId,
    sheetName: env.SHEET_NAME || defaults.sheetName,
    circuitSheetName: env.CIRCUIT_SHEET_NAME || "Circuito",
    familyBookDocId: env.FAMILY_BOOK_DOC_ID || defaults.familyBookDocId,
    familyTreeDocId: env.FAMILY_TREE_DOC_ID || defaults.familyTreeDocId,
    familyTreeStateMarker: env.FAMILY_TREE_STATE_MARKER || defaults.familyTreeStateMarker,
    familyBookPdfName: env.FAMILY_BOOK_PDF_NAME || "Libro de recuerdos de Elvia.pdf",
    model: env.OPENAI_MODEL || defaults.model,
    openaiApiKey: env.OPENAI_API_KEY,
    serviceAccountJson: env.GOOGLE_SERVICE_ACCOUNT_JSON
  };
}

function base64UrlEncode(input) {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : new Uint8Array(input);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function pemToArrayBuffer(pem) {
  const clean = pem.replace(/-----BEGIN PRIVATE KEY-----/g, "").replace(/-----END PRIVATE KEY-----/g, "").replace(/\s+/g, "");
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes.buffer;
}

async function getGoogleAccessToken(serviceAccountJson) {
  const account = JSON.parse(serviceAccountJson);
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64UrlEncode(JSON.stringify({
    iss: account.client_email,
    scope: [
      "https://www.googleapis.com/auth/spreadsheets",
      "https://www.googleapis.com/auth/documents",
      "https://www.googleapis.com/auth/drive"
    ].join(" "),
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600
  }));
  const signingInput = `${header}.${claims}`;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToArrayBuffer(account.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(signingInput));
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${signingInput}.${base64UrlEncode(signature)}`
    })
  });
  if (!response.ok) throw new Error(`Google service account auth failed: ${response.status}`);
  const result = await response.json();
  if (!result.access_token) throw new Error("Google service account returned no access token");
  return result.access_token;
}

async function openAiRequest(path, apiKey, body) {
  const response = await fetch(`https://api.openai.com/v1/${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}` },
    body
  });
  if (!response.ok) throw new Error(`OpenAI ${path} failed: ${response.status}`);
  return response.json();
}

async function transcribeAudio(file, apiKey) {
  const form = new FormData();
  form.append("file", file, file.name || "voice-note.webm");
  form.append("model", "whisper-1");
  form.append("language", "es");
  form.append("temperature", "0");
  const result = await openAiRequest("audio/transcriptions", apiKey, form);
  return String(result.text || "").trim();
}

async function askElvia(cfg, transcript, history) {
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.openaiApiKey}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      model: cfg.model,
      temperature: 0.7,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: JSON.stringify({ recentConversation: history, currentMessage: transcript, includesVoice: true }) }
      ],
      response_format: { type: "json_schema", json_schema: responseSchema }
    })
  });
  if (!response.ok) throw new Error(`OpenAI chat completion failed: ${response.status}`);
  const result = await response.json();
  const content = result.choices?.[0]?.message?.content || "{}";
  return JSON.parse(content);
}

function encodeRange(range) {
  return encodeURIComponent(range).replace(/%21/g, "!").replace(/%3A/g, ":");
}

async function readInteractionRows(token, cfg) {
  const range = encodeRange(`${cfg.sheetName}!A:ZZ`);
  const response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${cfg.spreadsheetId}/values/${range}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (!response.ok) throw new Error(`Google Sheets read failed: ${response.status}`);
  const data = await response.json();
  const values = data.values || [];
  if (values.length < 2) return [];
  const headers = values[0].map((value) => String(value || "").trim());
  return values.slice(1).map((row, index) => {
    const item = {};
    headers.forEach((header, column) => { if (header) item[header] = row[column] ?? ""; });
    return { ...item, _sheetRowNumber: index + 2 };
  }).filter((row) => String(row.chatId || "").trim() === cfg.targetChatId);
}

async function appendInteractionRow(token, cfg, row) {
  const headerRange = encodeRange(`${cfg.sheetName}!1:1`);
  const headerResponse = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${cfg.spreadsheetId}/values/${headerRange}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (!headerResponse.ok) throw new Error(`Google Sheets header read failed: ${headerResponse.status}`);
  const headerData = await headerResponse.json();
  const headers = (headerData.values?.[0] || []).map((value) => String(value || "").trim());
  const values = headers.map((header) => row[header] == null ? "" : String(row[header]));
  const appendRange = encodeRange(`${cfg.sheetName}!A:A`);
  const response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${cfg.spreadsheetId}/values/${appendRange}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ values: [values] })
  });
  if (!response.ok) throw new Error(`Google Sheets append failed: ${response.status}`);
}

async function appendTextToDoc(token, documentId, text) {
  const response = await fetch(`https://docs.googleapis.com/v1/documents/${documentId}:batchUpdate`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ requests: [{ insertText: { endOfSegmentLocation: {}, text } }] })
  });
  if (!response.ok) throw new Error(`Google Docs append failed: ${response.status}`);
}

const circuitHeaders = ["participantId", "participantName", "responsesJson", "completedJson", "completedCount", "completedAt", "updatedAt"];

async function ensureCircuitSheet(token, cfg) {
  const metadataUrl = new URL(`https://sheets.googleapis.com/v4/spreadsheets/${cfg.spreadsheetId}`);
  metadataUrl.searchParams.set("fields", "sheets.properties(sheetId,title)");
  const metadataResponse = await fetch(metadataUrl, { headers: { Authorization: `Bearer ${token}` } });
  if (!metadataResponse.ok) throw new Error(`Google Sheets read failed: ${metadataResponse.status}`);
  const metadata = await metadataResponse.json();
  const exists = (metadata.sheets || []).some((sheet) => sheet.properties?.title === cfg.circuitSheetName);

  if (!exists) {
    const createResponse = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${cfg.spreadsheetId}:batchUpdate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ requests: [{ addSheet: { properties: { title: cfg.circuitSheetName } } }] })
    });
    if (!createResponse.ok) throw new Error(`Google Sheets create circuit tab failed: ${createResponse.status}`);
  }

  const headerRange = encodeRange(`${cfg.circuitSheetName}!A1:G1`);
  const headerResponse = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${cfg.spreadsheetId}/values/${headerRange}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (!headerResponse.ok) throw new Error(`Google Sheets circuit header read failed: ${headerResponse.status}`);
  const headerData = await headerResponse.json();
  if (!headerData.values?.[0]?.length) {
    const updateResponse = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${cfg.spreadsheetId}/values/${headerRange}?valueInputOption=RAW`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ values: [circuitHeaders] })
    });
    if (!updateResponse.ok) throw new Error(`Google Sheets circuit header write failed: ${updateResponse.status}`);
  }
}

async function readCircuitRows(token, cfg) {
  await ensureCircuitSheet(token, cfg);
  const range = encodeRange(`${cfg.circuitSheetName}!A2:G`);
  const response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${cfg.spreadsheetId}/values/${range}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (!response.ok) throw new Error(`Google Sheets circuit read failed: ${response.status}`);
  const data = await response.json();
  return (data.values || []).map((row) => ({
    participantId: String(row[0] || ""),
    participantName: String(row[1] || ""),
    responses: safeJsonArray(row[2]),
    completed: safeJsonArray(row[3]),
    completedCount: Number(row[4] || 0),
    completedAt: String(row[5] || ""),
    updatedAt: String(row[6] || "")
  }));
}

function safeJsonArray(value) {
  try {
    const parsed = JSON.parse(String(value || "[]"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function getCircuitParticipant(env, participantId) {
  if (!/^[\w-]{16,80}$/.test(participantId || "")) {
    return Response.json({ error: "Invalid participant ID" }, { status: 400 });
  }
  const cfg = config(env);
  const token = await getGoogleAccessToken(cfg.serviceAccountJson);
  const rows = await readCircuitRows(token, cfg);
  const participant = rows.find((row) => row.participantId === participantId);
  return participant
    ? Response.json(participant)
    : Response.json({ error: "Participant not found" }, { status: 404 });
}

export async function saveCircuitParticipant(env, body) {
  const participantId = String(body.participantId || "");
  const participantName = String(body.participantName || "").trim().slice(0, 80);
  if (!/^[\w-]{16,80}$/.test(participantId) || participantName.length < 2) {
    return Response.json({ error: "Participant ID and name are required" }, { status: 400 });
  }

  const responses = Array.isArray(body.responses)
    ? body.responses.slice(0, 20).map((value) => String(value || "").slice(0, 1000))
    : [];
  const completed = Array.isArray(body.completed)
    ? body.completed.slice(0, 20).map(Boolean)
    : [];
  const completedCount = completed.filter(Boolean).length;
  const completedAt = completedCount === 20
    ? String(body.completedAt || new Date().toISOString())
    : "";

  const cfg = config(env);
  const token = await getGoogleAccessToken(cfg.serviceAccountJson);
  const rows = await readCircuitRows(token, cfg);
  const index = rows.findIndex((row) => row.participantId === participantId);
  const rowNumber = index < 0 ? null : index + 2;
  const values = [
    participantId,
    participantName,
    JSON.stringify(responses),
    JSON.stringify(completed),
    String(completedCount),
    completedAt,
    new Date().toISOString()
  ];
  const range = rowNumber
    ? encodeRange(`${cfg.circuitSheetName}!A${rowNumber}:G${rowNumber}`)
    : encodeRange(`${cfg.circuitSheetName}!A:G`);
  const url = rowNumber
    ? `https://sheets.googleapis.com/v4/spreadsheets/${cfg.spreadsheetId}/values/${range}?valueInputOption=RAW`
    : `https://sheets.googleapis.com/v4/spreadsheets/${cfg.spreadsheetId}/values/${range}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`;
  const response = await fetch(url, {
    method: rowNumber ? "PUT" : "POST",
    headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ values: [values] })
  });
  if (!response.ok) throw new Error(`Google Sheets circuit save failed: ${response.status}`);
  return Response.json({ ok: true, completedCount, completedAt });
}

export async function checkElviaGoogleAccess(env) {
  const cfg = config(env);
  const token = await getGoogleAccessToken(cfg.serviceAccountJson);

  const spreadsheetRange = encodeRange(`${cfg.sheetName}!1:1`);
  const sheetResponse = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${cfg.spreadsheetId}/values/${spreadsheetRange}`, {
    headers: { Authorization: `Bearer ${token}` }
  });

  const familyDocResponse = await fetch(`https://docs.googleapis.com/v1/documents/${cfg.familyBookDocId}?fields=title,documentId`, {
    headers: { Authorization: `Bearer ${token}` }
  });

  const familyTreeDocResponse = await fetch(`https://docs.googleapis.com/v1/documents/${cfg.familyTreeDocId}?fields=title,documentId`, {
    headers: { Authorization: `Bearer ${token}` }
  });

  return Response.json({
    ok: sheetResponse.ok && familyDocResponse.ok && familyTreeDocResponse.ok,
    spreadsheetRead: sheetResponse.ok,
    familyDocRead: familyDocResponse.ok,
    familyTreeDocRead: familyTreeDocResponse.ok
  }, {
    status: sheetResponse.ok && familyDocResponse.ok && familyTreeDocResponse.ok ? 200 : 403
  });
}

export async function processElviaWebAudio(request, env) {
  const cfg = config(env);
  const form = await request.formData();
  const audio = form.get("audio");
  if (!(audio instanceof File) || audio.size === 0) {
    return Response.json({ error: "Audio file is required" }, { status: 400 });
  }
  if (audio.size > 25 * 1024 * 1024) {
    return Response.json({ error: "Audio exceeds the 25 MB limit" }, { status: 413 });
  }

  const transcript = await transcribeAudio(audio, cfg.openaiApiKey);
  if (!transcript) return Response.json({ error: "No se detectó voz en la nota" }, { status: 422 });

  const googleToken = await getGoogleAccessToken(cfg.serviceAccountJson);
  const rows = await readInteractionRows(googleToken, cfg);
  const history = rows.filter((row) => row.userText && row.userText !== cfg.familyTreeStateMarker)
    .slice(-20)
    .map((row) => ({ timestamp: row.timestamp || "", user: row.userText || "", assistant: row.assistantReply || "" }));
  const result = await askElvia(cfg, transcript, history);
  const people = Array.isArray(result.people) ? result.people : [];
  const relationships = Array.isArray(result.relationships) ? result.relationships : [];
  const chapters = result.chapterTitle && result.chapterText
    ? [{ title: result.chapterTitle, text: result.chapterText }]
    : [];
  const reply = result.reply || "Gracias por compartirlo conmigo, señora Elvia. ¿Qué más le gustaría contarme?";

  await appendInteractionRow(googleToken, cfg, {
    timestamp: new Date().toISOString(),
    chatId: cfg.targetChatId,
    userText: transcript,
    assistantReply: reply,
    mood: result.emotionalState || "",
    plans: result.plans || "",
    chaptersJson: JSON.stringify(chapters),
    peopleJson: JSON.stringify(people),
    relationshipsJson: JSON.stringify(relationships),
    chapterTitle: result.chapterTitle || "",
    chapterText: result.chapterText || ""
  });

  if (result.chapterTitle && result.chapterText) {
    await appendTextToDoc(googleToken, cfg.familyBookDocId, `\n\n${result.chapterTitle}\n\n${result.chapterText}\n`);
  }

  return Response.json({ ok: true, transcript, reply, emotionalState: result.emotionalState || "", plans: result.plans || "" });
}