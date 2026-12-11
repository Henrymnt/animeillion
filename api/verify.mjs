export default async function handler(req, res) {
    res.setHeader("Access-Control-Allow-Origin", "https://henrymnt.github.io");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    if (req.method === "OPTIONS") return res.status(200).end();

    if (req.method !== "POST") {
        return res.status(405).json({ _error: "Method not allowed" });
    }

    const { userInput, category } = req.body || {};
    if (!userInput || !category) {
        return res.status(400).json({ _error: "Missing userInput or category" });
    }
    if (typeof category.geminiinstructions == 'undefined') {
        category["geminiinstructions"] = "None"
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        return res.status(500).json({ _error: "GEMINI_API_KEY is not set on Vercel" });
    }

    const proto = String.fromCharCode(104, 116, 116, 112, 115, 58, 47, 47);
    const host = ["generativelanguage", "googleapis", "com"].join(".");
    const path = ["v1beta", "models", "gemini-3.5-flash-lite:generateContent"].join("/");
    const apiUrl = `${proto}${host}/${path}`;

    const promptText = `You are the anime trivia judge for "Animeillion: Mt. Fuji Ascent".
Determine if the player's answer is a factually valid match for the prompt and hint below.

Rules:
1. Be generous with spelling, single-word character mononyms, English/Romaji titles, or acronyms (e.g. "Isla" -> valid white/silver-haired character from Plastic Memories; "Kare Kano" or "His and Her Circumstances" -> valid 1990s anime).
2. Be STRICT on factual accuracy (e.g. if the prompt asks for a 1990s anime, it must have premiered between 1990 and 1999; if Studio Ghibli, it must be produced by Studio Ghibli; if it asks for an official hero in One Punch Man; reject Black S. because they are not registered; if it asks for an upcoming show [accurate as of Dec. 2026], include the new Evangelion series (unnamed) because it has announced to be in production). If in doubt, consult the hint and allow technicalities (that's what makes the game fun).
3. Be STRICT on category. If the user inputs the name of a character in the show and not the show itself, do not mark the answer as correct. 
4. Estimate mainstream anime fanbase popularity from 1 to 99 (90+ = mega-mainstream; 70-90 = mainstream not as well-known; 40-69 = well-documented classic/seasonals; 15-39 = solid anime fan knowledge; 3-14 = obscure deep cuts). Think in the lens of an average anime viewer rather than an "otaku". Also, creative, out-of-the-box answers that are "fun" or "overlooked" when compared to the question should be given a lower popularity score.
5. Follow the override instructions listed below exactly (they change the fundemental rules of the game).
6. Verify accuracy (and especially that of the source anime) with multiple sources if possible.
7. Respond ONLY with a valid JSON object using this exact structure (no markdown fences):
{"isValid": true, "canonicalName": "Official Title or Name", "animeTitle": "Source Anime Name", "popularity": 18, "triviaNote": "Short 1-line trivia note", "rejectionReason": "Reason if invalid"}

Prompt: "${category.prompt}"
Hint/Rules: "${category.hint}"
Override Instructions: "${category.geminiinstructions}"
Player's Answer: "${userInput}"`;

// Sample Questions: "${category.answers}"
// 6. Base answers off of the given sample questions below.

    const payload = {
        contents: [{ parts: [{ text: promptText }] }],
        generationConfig: {
            responseMimeType: "application/json"
        }
    };

    const delays = new Array(500, 1000);
    let lastError = "";
    for (let attempt = 0; attempt <= delays.length; attempt++) {
        try {
            const response = await fetch(apiUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-goog-api-key': apiKey
                },
                body: JSON.stringify(payload)
            });
            if (!response.ok) {
                const errText = await response.text();
                lastError = `HTTP ${response.status}: ${errText}`;
                throw new Error(lastError);
            }
            const data = await response.json();
            const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
            if (!rawText) {
                lastError = "Empty AI response";
                throw new Error(lastError);
            }
            const cleanedJson = rawText.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
            return res.status(200).json(JSON.parse(cleanedJson));
        } catch (err) {
            lastError = err.cause?.message || err.message || "Network error";
            if (attempt === delays.length) {
                return res.status(500).json({ _error: lastError });
            }
            await new Promise(r => setTimeout(r, delays[attempt]));
        }
    }
    return res.status(500).json({ _error: lastError });
}
