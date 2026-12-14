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

    // =========================================================================
    // 1. BYPASS GEMINI COMPLETELY IF "NO AI CHECK" IS SPECIFIED
    // =========================================================================
    const instructions = (category.geminiinstructions || "").toLowerCase();
    if (instructions.includes("no ai check")) {
        const cleanInput = userInput.trim().toLowerCase();
        const answersList = Array.isArray(category.answers) ? category.answers : [];

        // Validate directly against category.answers
        const matchedAnswer = answersList.find(ans => {
            const ansText = typeof ans === "string" ? ans : (ans.name || ans.title || "");
            return ansText.trim().toLowerCase() === cleanInput;
        });

        if (matchedAnswer) {
            return res.status(200).json({
                isValid: true,
                canonicalName: typeof matchedAnswer === "string" ? matchedAnswer : matchedAnswer.name,
                animeTitle: matchedAnswer.animeTitle || category.prompt,
                popularity: matchedAnswer.popularity || 50,
                triviaNote: "Verified directly from category answer list.",
                rejectionReason: ""
            });
        } else {
            return res.status(200).json({
                isValid: false,
                canonicalName: "",
                animeTitle: "",
                popularity: 0,
                triviaNote: "",
                rejectionReason: "Not in the accepted answers list for this question."
            });
        }
    }

    // =========================================================================
    // 2. NORMAL GEMINI FLOW
    // =========================================================================
    if (Array.isArray(category.answers) && category.answers.length > 12) {
        category.answers.splice(6, category.answers.length - 12);
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        return res.status(500).json({ _error: "GEMINI_API_KEY is not set on Vercel" });
    }

    const apiUrl = "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent";

    // Build override block only if instructions exist and aren't empty
    const hasOverride = category.geminiinstructions && category.geminiinstructions.trim() !== "";
    const overrideBlock = hasOverride
        ? `\nCRITICAL OVERRIDE INSTRUCTIONS (THESE SUPERSEDE ALL STANDARD RULES ABOVE):\n${category.geminiinstructions.trim()}\n`
        : "";

    const systemPrompt = `You are the anime trivia judge for "Animeillion: Mt. Fuji Ascent".
Determine if the player's answer is a factually valid match for the prompt and hint.

Standard Rules:
1. Be generous with spelling, single-word character mononyms, English/Romaji titles, or acronyms (e.g., "Isla" -> valid white/silver-haired character from Plastic Memories; "Kare Kano" or "His and Her Circumstances" -> valid 1990s anime).
2. Be STRICT on factual accuracy (e.g., if the prompt asks for a 1990s anime, it must have premiered between 1990 and 1999; if it asks for an official hero in One Punch Man, reject Black S. because they are not registered). If in doubt, consult the hint and allow technicalities.
3. Be STRICT on category. If the user inputs the name of a character in the show and not the show itself, do not mark the answer as correct.
4. Estimate mainstream anime fanbase popularity from 1 to 99 (90+ = mega-mainstream; 70-89 = mainstream; 40-69 = well-documented classic/seasonal; 15-39 = solid anime fan knowledge; 3-14 = obscure deep cuts). Judge from the perspective of an average anime viewer. Give creative, overlooked answers a lower popularity score.
5. Base new answers off of the given sample answers and verify accuracy across multiple sources.
${overrideBlock}`;

    const userPrompt = `Prompt: "${category.prompt}"
Hint/Rules: "${category.hint || 'None'}"
Sample Answers: ${JSON.stringify(category.answers || [])}
Player's Answer: "${userInput}"`;

    const payload = {
        systemInstruction: {
            parts: [{ text: systemPrompt }]
        },
        contents: [
            {
                role: "user",
                parts: [{ text: userPrompt }]
            }
        ],
        generationConfig: {
            responseMimeType: "application/json",
            responseSchema: {
                type: "OBJECT",
                properties: {
                    isValid: { type: "BOOLEAN" },
                    canonicalName: { type: "STRING", description: "Official Title or Name" },
                    animeTitle: { type: "STRING", description: "Source Anime Name" },
                    popularity: { type: "INTEGER", description: "Popularity score from 1 to 99" },
                    triviaNote: { type: "STRING", description: "Short 1-line trivia note" },
                    rejectionReason: { type: "STRING", description: "Reason if invalid, empty string if valid" }
                },
                required: ["isValid", "canonicalName", "animeTitle", "popularity", "triviaNote", "rejectionReason"]
            }
        }
    };

    const delays = [500, 1000];
    let lastError = "";
    
    for (let attempt = 0; attempt <= delays.length; attempt++) {
        try {
            const response = await fetch(apiUrl, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "x-goog-api-key": apiKey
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
            
            return res.status(200).json(JSON.parse(rawText));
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
