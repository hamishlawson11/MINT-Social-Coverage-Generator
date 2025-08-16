import { NextRequest, NextResponse } from "next/server";

// Define type for cached follower data
interface CachedFollowerData {
  exactCount: number;
  uiDisplay: string;
  source: string;
  username: string;
  accountName: string;
  isVerified: boolean;
  isPrivate: boolean;
  followingCount: number | null;
  postsCount: number | null;
}

// Simple in-memory cache for follower data (5 minute TTL)
const followerCache = new Map<string, { data: CachedFollowerData; timestamp: number }>();
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

function getCacheKey(username: string, platform: string): string {
  return `${platform}:${username.toLowerCase()}`;
}

function getCachedData(username: string, platform: string): CachedFollowerData | null {
  const key = getCacheKey(username, platform);
  const cached = followerCache.get(key);
  
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    console.log(`Cache hit for ${key}`);
    return cached.data;
  }
  
  // Clean up expired entries
  if (cached && Date.now() - cached.timestamp >= CACHE_TTL) {
    followerCache.delete(key);
  }
  
  return null;
}

function setCachedData(username: string, platform: string, data: CachedFollowerData): void {
  const key = getCacheKey(username, platform);
  followerCache.set(key, { data, timestamp: Date.now() });
  console.log(`Cached data for ${key}`);
}

export async function POST(request: NextRequest) {
  try {
    const { username, platform, brightdataKey: clientBrightdataKey, openaiKey } = await request.json();

    if (!username) {
      return NextResponse.json(
        { error: "Username is required" },
        { status: 400 }
      );
    }

    // Check cache first
    const cachedResult = getCachedData(username, platform || 'instagram_post');
    if (cachedResult) {
      return NextResponse.json({
        ...cachedResult,
        source: "cache"
      });
    }

    // Use environment variable if available, otherwise use client-provided key
    const brightdataKey = process.env.BRIGHTDATA_API_KEY || clientBrightdataKey;
    
    // Use different datasets for different platforms
    let datasetId;
    if (platform === 'tiktok') {
      datasetId = 'gd_l1villgoiiidt09ci'; // TikTok dataset
    } else if (platform === 'facebook_post') {
      datasetId = 'gd_lkaxegm826bjpoo9m5'; // Facebook dataset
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
        exactCount: mockCount,
        uiDisplay: mockCount >= 1000000 ? `${(mockCount / 1000000).toFixed(1)}M`.replace(/\.0M$/, 'M') 
                   : mockCount >= 1000 ? `${(mockCount / 1000).toFixed(1)}K`.replace(/\.0K$/, 'K')
                   : mockCount.toString(),
        source: "mock",
        username,
        accountName: username,
        isVerified: Math.random() > 0.5, // Random verification status for mock
        isPrivate: false,
        followingCount: Math.floor(Math.random() * 5000),
        postsCount: Math.floor(Math.random() * 1000),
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
    // Determine URL and request body based on platform
    let targetUrl;
    let requestBody;
    let brightdataTriggerUrl;
    
    if (platform === 'facebook_post') {
      // Facebook uses a different API format with user_name instead of URL
      brightdataTriggerUrl = `https://api.brightdata.com/datasets/v3/trigger?dataset_id=${datasetId}&include_errors=true&type=discover_new&discover_by=user_name`;
      requestBody = JSON.stringify([{
        "user_name": username,
        "start_date": "",
        "end_date": ""
      }]);
      console.log(`Fetching follower data for Facebook page: ${username}`);
    } else {
      // Instagram and TikTok use URL-based requests
      if (platform === 'tiktok') {
        targetUrl = `https://www.tiktok.com/@${username}`;
      } else {
        // Default to Instagram for instagram_post, instagram_story, or unknown platforms
        targetUrl = `https://www.instagram.com/${username}/`;
      }
      
      brightdataTriggerUrl = `https://api.brightdata.com/datasets/v3/trigger?dataset_id=${datasetId}&include_errors=true`;
      requestBody = JSON.stringify([{ url: targetUrl }]);
      console.log(`Fetching follower data for ${platform} account: ${targetUrl}`);
    }

    try {
      // Step 1: Trigger the scraping job
      const triggerResponse = await fetch(brightdataTriggerUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${brightdataKey}`,
          "Content-Type": "application/json",
        },
        body: requestBody,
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

      // Step 2: Poll for results using adaptive polling strategy
      const snapshotUrl = `https://api.brightdata.com/datasets/v3/snapshot/${snapshotId}?format=json`;
      const maxRetries = 50; // More attempts with adaptive timing
      
      // Adaptive polling: start fast, then slow down
      const getRetryDelay = (attempt: number) => {
        if (attempt < 5) return 2000;      // First 5 attempts: 2 seconds (fast)
        if (attempt < 15) return 5000;     // Next 10 attempts: 5 seconds (medium)
        return 10000;                      // Remaining attempts: 10 seconds (slow)
      };

      let attempt = 0;
      let snapshotData = null;

      while (attempt < maxRetries) {
        const currentDelay = getRetryDelay(attempt);
        console.log(
          `Polling attempt ${attempt + 1}/${maxRetries} for snapshot ${snapshotId} (next check in ${currentDelay/1000}s)`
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
            await new Promise((resolve) => setTimeout(resolve, getRetryDelay(attempt)));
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
          if (platform === 'facebook_post') {
            // For Facebook, check if we have the user_name in input
            if (result && result.input && result.input.user_name === username) {
              // Data is ready
              break;
            }
          } else {
            // For Instagram/TikTok, check URL
            if (result && result.input && result.input.url === targetUrl) {
              // Data is ready
              break;
            }
          }
        }

        // If no data yet, wait and retry with adaptive timing
        attempt++;
        if (attempt < maxRetries) {
          const nextDelay = getRetryDelay(attempt);
          console.log(
            `No data ready yet, waiting ${nextDelay / 1000} seconds before retry...`
          );
          await new Promise((resolve) => setTimeout(resolve, nextDelay));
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

      const displayName = platform === 'facebook_post' ? username : `@${username}`;
      console.log(`Follower data for ${displayName}:`);
      console.log(`  Exact count: ${exactCount}`);
      console.log(`  UI display: ${uiDisplay}`);
      console.log(
        `  Account name: ${
          result.account || result.profile_name || result.full_name || username
        }`
      );

      const responseData = {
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
      };

      // Cache the successful result
      setCachedData(username, platform || 'instagram_post', responseData);

      return NextResponse.json(responseData);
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
