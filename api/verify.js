export default async function handler(req, res) {
  // Allow your GitHub Pages site to call this backend
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(200).end();

  const { userInput, category } = req.body;
  const apiKey = process.env.GEMINI_API_KEY; // Safely hidden on Vercel!
  const apiUrl = `https://googleapis.com{apiKey}`;

  const response = await fetch(apiUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: `Category: ${category}. Input: ${userInput}` }] }]
    })
  });

  const data = await response.json();
  res.status(200).json(data);
}
