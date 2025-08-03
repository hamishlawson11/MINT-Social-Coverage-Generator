import { NextRequest, NextResponse } from "next/server";
import OpenAI from "openai";

export async function POST(request: NextRequest) {
  try {
    const { username, scrapflyKey, openaiKey } = await request.json();

    if (!username) {
      return NextResponse.json(
        { error: "Username is required" },
        { status: 400 }
      );
    }

    if (!scrapflyKey) {
      // Return mock data if no ScrapFly key
      const mockFollowerCounts = [1234, 5678, 12340, 98765, 234567, 1000000];
      const mockCount =
        mockFollowerCounts[
          Math.floor(Math.random() * mockFollowerCounts.length)
        ];
      return NextResponse.json({
        followerCount: mockCount,
        source: "mock",
        username,
      });
    }

    if (!openaiKey) {
      return NextResponse.json(
        { error: "OpenAI API key is required" },
        { status: 400 }
      );
    }

    // Use ScrapFly API directly
    const instagramUrl = `https://www.instagram.com/${username}/`;
    const scrapflyApiUrl = "https://api.scrapfly.io/scrape";

    const params = new URLSearchParams({
      key: scrapflyKey,
      url: instagramUrl,
      render_js: "true",
      country: "US",
      asp: "true",
      wait: "3000",
      "headers[User-Agent]":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36",
    });

    const response = await fetch(`${scrapflyApiUrl}?${params.toString()}`);

    if (!response.ok) {
      return NextResponse.json(
        {
          error: `ScrapFly API error: ${response.status} ${response.statusText}`,
        },
        { status: 500 }
      );
    }

    const scrapflyData = await response.json();

    if (!scrapflyData.result?.content) {
      return NextResponse.json(
        { error: "Failed to scrape Instagram page" },
        { status: 500 }
      );
    }

    // Use OpenAI to parse the follower count from the HTML
    const openai = new OpenAI({ apiKey: openaiKey });

    // Extract a relevant portion of the HTML that likely contains follower info
    const htmlContent = scrapflyData.result.content;
    const relevantSection = htmlContent.substring(0, 50000); // Limit to first 50k chars for token efficiency

    // Debug: Log HTML content to console
    console.log(`HTML content for @${username} (first 2000 chars):`);
    console.log(htmlContent.substring(0, 2000));
    console.log("--- End HTML snippet ---");

    const aiResponse = await openai.chat.completions.create({
      model: "gpt-4o-mini", // Using mini for cost efficiency
      messages: [
        {
          role: "user",
          content: `Analyze this Instagram profile page HTML and extract BOTH the exact follower count AND the UI display format. Look for:

1. Exact numbers in JSON structures like "edge_followed_by":{"count":23247}
2. UI display text like "23.3K followers" or "1.2M followers"
3. Any JavaScript variables containing precise counts

Return BOTH values in this JSON format:
{
  "exactCount": NUMBER_FROM_DATA,
  "uiDisplay": "STRING_AS_SHOWN_IN_UI"
}

Examples:
- If data shows count:23247 and UI shows "23.3K" → {"exactCount": 23247, "uiDisplay": "23.3K"}
- If data shows count:1234567 and UI shows "1.2M" → {"exactCount": 1234567, "uiDisplay": "1.2M"}
- If only exact count found → {"exactCount": 23247, "uiDisplay": null}
- If only UI display found → {"exactCount": null, "uiDisplay": "23.3K"}

If you cannot find any follower data, return: {"exactCount": null, "uiDisplay": null}

HTML content:
${relevantSection}`,
        },
      ],
      max_tokens: 100,
    });

    const aiContent = aiResponse.choices[0]?.message?.content?.trim();

    if (!aiContent) {
      return NextResponse.json(
        { error: "Failed to parse follower count with AI" },
        { status: 500 }
      );
    }

    try {
      // Clean up the AI response - remove markdown formatting
      let cleanContent = aiContent.trim();

      // Remove markdown code blocks if present
      cleanContent = cleanContent
        .replace(/```json\s*/g, "")
        .replace(/```\s*/g, "");

      // Extract JSON object if it's embedded in text
      const jsonMatch = cleanContent.match(/\{[\s\S]*?\}/);
      if (jsonMatch) {
        cleanContent = jsonMatch[0];
      }

      const parsedResult = JSON.parse(cleanContent);
      const exactCount = parsedResult.exactCount;
      const uiDisplay = parsedResult.uiDisplay;

      return NextResponse.json({
        exactCount: exactCount,
        uiDisplay: uiDisplay,
        source: "scrapfly+ai",
        username,
      });
    } catch (parseError) {
      console.error("Failed to parse AI response:", aiContent);
      console.error("Parse error:", parseError);
      return NextResponse.json(
        { error: "Failed to parse AI response" },
        { status: 500 }
      );
    }
  } catch (error) {
    console.error("API Error:", error);
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}
