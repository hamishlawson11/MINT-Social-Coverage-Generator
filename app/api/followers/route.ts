import { NextRequest, NextResponse } from "next/server";
import OpenAI from "openai";

export async function POST(request: NextRequest) {
  try {
    const { username, platform, brightdataKey: clientBrightdataKey, openaiKey } = await request.json();

    if (!username) {
      return NextResponse.json(
        { error: "Username is required" },
        { status: 400 }
      );
    }

    // Use environment variable if available, otherwise use client-provided key
    const brightdataKey = process.env.BRIGHTDATA_API_KEY || clientBrightdataKey;
    
    // Use different datasets for different platforms
    let datasetId;
    if (platform === 'tiktok') {
      datasetId = 'gd_l1villgoiiidt09ci'; // TikTok dataset
    } else {
      datasetId = process.env.BRIGHTDATA_DATASET_ID || 'gd_l1vikfch901nx3by4'; // Instagram dataset
    }

    if (!brightdataKey) {
      // Return mock data if no BrightData key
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

    // OpenAI key is no longer required since BrightData provides structured data
    // Keep this check only if brightdataKey is not provided (for mock data functionality)
    if (!brightdataKey && !openaiKey) {
      return NextResponse.json(
        { error: "Either BrightData API key or OpenAI API key is required" },
        { status: 400 }
      );
    }

    // Use BrightData API - Step 1: Trigger scraping job
    // Determine URL based on platform
    let targetUrl;
    
    if (platform === 'tiktok') {
      targetUrl = `https://www.tiktok.com/@${username}`;
    } else {
      // Default to Instagram for instagram_post, instagram_story, or unknown platforms
      targetUrl = `https://www.instagram.com/${username}/`;
    }
    
    console.log(`Fetching follower data for ${platform} account: ${targetUrl}`);
    
    const brightdataTriggerUrl =
      `https://api.brightdata.com/datasets/v3/trigger?dataset_id=${datasetId}&include_errors=true`;

    try {
      // Step 1: Trigger the scraping job
      const triggerResponse = await fetch(brightdataTriggerUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${brightdataKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify([{ url: targetUrl }]),
      });

      if (!triggerResponse.ok) {
        const errorText = await triggerResponse
          .text()
          .catch(() => "Unknown error");
        console.error(
          `BrightData trigger API error: ${triggerResponse.status} ${triggerResponse.statusText}`,
          errorText
        );
        return NextResponse.json(
          {
            error: `BrightData trigger API error: ${triggerResponse.status} ${triggerResponse.statusText}. Check your API key and dataset configuration.`,
          },
          { status: 500 }
        );
      }

      const triggerData = await triggerResponse.json();
      console.log("BrightData trigger response:", triggerData);

      if (!triggerData || !triggerData.snapshot_id) {
        console.error(
          "BrightData trigger response missing snapshot_id:",
          triggerData
        );
        return NextResponse.json(
          { error: "Failed to trigger scraping job - no snapshot_id returned" },
          { status: 500 }
        );
      }

      const snapshotId = triggerData.snapshot_id;
      console.log(`BrightData job triggered, snapshot_id: ${snapshotId}`);

      // Step 2: Poll for results using snapshot_id
      const snapshotUrl = `https://api.brightdata.com/datasets/v3/snapshot/${snapshotId}?format=json`;
      const maxRetries = 30; // Wait up to 5 minutes (30 * 10 seconds)
      const retryDelay = 10000; // 10 seconds between retries

      let attempt = 0;
      let snapshotData = null;

      while (attempt < maxRetries) {
        console.log(
          `Polling attempt ${
            attempt + 1
          }/${maxRetries} for snapshot ${snapshotId}`
        );

        const snapshotResponse = await fetch(snapshotUrl, {
          headers: {
            Authorization: `Bearer ${brightdataKey}`,
          },
        });

        if (!snapshotResponse.ok) {
          const errorText = await snapshotResponse
            .text()
            .catch(() => "Unknown error");
          console.error(
            `BrightData snapshot API error: ${snapshotResponse.status} ${snapshotResponse.statusText}`,
            errorText
          );

          // If it's a 404, the snapshot might not be ready yet, continue polling
          if (snapshotResponse.status === 404 && attempt < maxRetries - 1) {
            attempt++;
            await new Promise((resolve) => setTimeout(resolve, retryDelay));
            continue;
          }

          return NextResponse.json(
            {
              error: `BrightData snapshot API error: ${snapshotResponse.status} ${snapshotResponse.statusText}`,
            },
            { status: 500 }
          );
        }

        snapshotData = await snapshotResponse.json();
        console.log(`Snapshot data received:`, snapshotData);

        // Check if data is ready
        if (
          snapshotData &&
          Array.isArray(snapshotData) &&
          snapshotData.length > 0
        ) {
          const result = snapshotData[0];
          if (result && result.input && result.input.url === targetUrl) {
            // Data is ready
            break;
          }
        }

        // If no data yet, wait and retry
        attempt++;
        if (attempt < maxRetries) {
          console.log(
            `No data ready yet, waiting ${
              retryDelay / 1000
            } seconds before retry...`
          );
          await new Promise((resolve) => setTimeout(resolve, retryDelay));
        }
      }

      if (
        !snapshotData ||
        !Array.isArray(snapshotData) ||
        snapshotData.length === 0
      ) {
        console.error(
          "BrightData snapshot data missing or empty after polling:",
          snapshotData
        );
        return NextResponse.json(
          {
            error:
              "Failed to get scraped data - polling timeout or no data returned",
          },
          { status: 500 }
        );
      }

      // Get the first result from the array
      const result = snapshotData[0];

      if (!result) {
        console.error("BrightData result missing:", result);
        return NextResponse.json(
          { error: "Failed to scrape social media page - no result in snapshot" },
          { status: 500 }
        );
      }

      // BrightData returns structured JSON data with follower information
      console.log("BrightData result structure:", Object.keys(result));
      console.log("BrightData result data:", result);

      // Extract follower data directly from BrightData's structured response
      if (!result.followers) {
        console.error(
          "BrightData result missing followers field. Available fields:",
          Object.keys(result)
        );
        return NextResponse.json(
          {
            error:
              "Failed to get follower count - no followers field in BrightData response",
          },
          { status: 500 }
        );
      }

      const exactCount = result.followers;

      // Generate UI display format based on the exact count
      let uiDisplay = null;
      if (exactCount >= 1000000) {
        uiDisplay = `${(exactCount / 1000000).toFixed(1)}M`;
      } else if (exactCount >= 1000) {
        uiDisplay = `${(exactCount / 1000).toFixed(1)}K`;
      } else {
        uiDisplay = exactCount.toString();
      }

      // Remove trailing .0 for cleaner display
      uiDisplay = uiDisplay.replace(/\.0([KM])$/, "$1");

      console.log(`Follower data for @${username}:`);
      console.log(`  Exact count: ${exactCount}`);
      console.log(`  UI display: ${uiDisplay}`);
      console.log(
        `  Account name: ${
          result.account || result.profile_name || result.full_name || username
        }`
      );

      return NextResponse.json({
        exactCount: exactCount,
        uiDisplay: uiDisplay,
        source: "brightdata",
        username,
        accountName:
          result.account || result.profile_name || result.full_name || username,
        isVerified: result.is_verified || false,
        isPrivate: result.is_private || false,
        followingCount: result.following || null,
        postsCount: result.posts_count || null,
      });
    } catch (fetchError) {
      if (fetchError instanceof Error && fetchError.name === "AbortError") {
        console.error("BrightData request timed out");
        return NextResponse.json(
          {
            error:
              "Request timed out. This might be due to Vercel function limits or BrightData API delays.",
          },
          { status: 408 }
        );
      }
      throw fetchError;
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
