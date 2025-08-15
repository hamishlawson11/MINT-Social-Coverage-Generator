import OpenAI from "openai";

// Types for platform detection
export type ScreenshotPlatform = 'instagram_story' | 'instagram_post' | 'tiktok';

export interface PlatformDetectionResult {
  platform: ScreenshotPlatform;
  confidence: number;
  username?: string;
}

export interface UsernameExtractionResult {
  usernames: string[];
  detectedUsername?: string;
  platform: ScreenshotPlatform;
}

// Platform-specific UI characteristics
export const PLATFORM_INDICATORS = {
  instagram_story: {
    keywords: ['instagram story', 'story', 'mobile', 'vertical'],
    uiElements: ['story', 'mobile format', 'vertical layout']
  },
  instagram_post: {
    keywords: ['instagram post', 'blue follow', 'comments section'],
    uiElements: ['blue follow button', 'comments on right', 'horizontal layout']
  },
  tiktok: {
    keywords: ['tiktok', 'red follow', 'video platform'],
    uiElements: ['red follow button', 'video content', 'vertical format']
  }
};

// Platform detection function using AI
export const detectPlatform = async (imageDataUrl: string, openai: OpenAI): Promise<PlatformDetectionResult> => {
  try {
          const response = await openai.chat.completions.create({
        model: "gpt-4o",
        messages: [
          {
            role: "user",
            content: [
              {
                type: "text",
                text: `Analyze this screenshot and determine the platform. Look for these specific VISUAL CHARACTERISTICS (not dimensions):

1. Instagram Story: Mobile vertical format, story interface, needs cropping
2. Instagram Post: Horizontal layout with image on left and UI panel on right, NO "Follow" button next to username, standard Instagram icons (heart/comment/share/bookmark), "Add a comment..." field visible
3. TikTok: Vertical format, red "Follow" button, video content

Key indicators for Instagram Post:
- Image content on left, white UI panel on right
- Username with blue verification badge (no "Follow" button)
- Standard Instagram interaction icons at bottom
- "Add a comment..." text field visible
- Profile picture next to username

Return ONLY a JSON object with:
- "platform": "instagram_story", "instagram_post", or "tiktok"
- "confidence": number 0-1
- "username": the username if visible (extract from appropriate location based on platform)

Example: {"platform": "instagram_post", "confidence": 0.95, "username": "siaarkalis"}`,
              },
              {
                type: "image_url",
                image_url: {
                  url: imageDataUrl,
                },
              },
            ],
          },
        ],
        max_tokens: 200,
      });

    const content = response.choices[0]?.message?.content?.trim() || "";
    console.log("Platform detection response:", content);

    // Parse the JSON response
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const result = JSON.parse(jsonMatch[0]);
      return {
        platform: result.platform || 'instagram_story',
        confidence: result.confidence || 0.5,
        username: result.username
      };
    }

          // Fallback detection based on keywords
      const lowerContent = content.toLowerCase();
      if (lowerContent.includes('tiktok') || lowerContent.includes('red follow')) {
        return { platform: 'tiktok', confidence: 0.8 };
      } else if (lowerContent.includes('instagram post') || lowerContent.includes('horizontal layout') || lowerContent.includes('ui panel') || lowerContent.includes('add a comment')) {
        return { platform: 'instagram_post', confidence: 0.8 };
      } else {
        return { platform: 'instagram_story', confidence: 0.6 };
      }
  } catch (error) {
    console.error("Platform detection error:", error);
    return { platform: 'instagram_story', confidence: 0.5 };
  }
};

// Enhanced image processing based on platform
export const processImageByPlatform = async (
  imageDataUrl: string, 
  platform: ScreenshotPlatform,
  cropTop: number = 165,
  cropBottom: number = 280
): Promise<string> => {
  console.log(`Processing image with platform: ${platform}`);
  
  if (platform === 'instagram_story') {
    console.log("Applying cropping for Instagram story...");
    // Apply cropping for Instagram stories (mobile format)
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d")!;

        // Calculate cropped dimensions using state values
        const croppedHeight = img.height - cropTop - cropBottom;

        // Ensure we have a valid crop area
        if (croppedHeight <= 0) {
          console.log("Cropped height <= 0, returning original");
          resolve(imageDataUrl);
          return;
        }

        // Use higher resolution canvas for better quality
        const scale = 2;
        canvas.width = img.width * scale;
        canvas.height = croppedHeight * scale;
        ctx.scale(scale, scale);

        // Enable high-quality rendering
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";

        // Draw the cropped section (middle part of the image)
        ctx.drawImage(
          img,
          0,
          cropTop,
          img.width,
          croppedHeight,
          0,
          0,
          img.width,
          croppedHeight
        );

        console.log(`Cropped image: ${img.width}x${croppedHeight}`);
        resolve(canvas.toDataURL("image/png", 1.0));
      };
      img.src = imageDataUrl;
    });
  } else {
    console.log(`No cropping needed for platform: ${platform}, returning original`);
    // For Instagram posts and TikTok, return original (no cropping needed)
    return imageDataUrl;
  }
};

// Helper function to crop top of image for story poster detection
export const cropImageTop = (imageDataUrl: string): Promise<string> => {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d")!;

      // Crop only the top 400px to capture story poster
      const cropHeight = Math.min(400, img.height);
      canvas.width = img.width;
      canvas.height = cropHeight;

      // Draw only the top portion of the image
      ctx.drawImage(
        img,
        0,
        0,
        img.width,
        cropHeight, // source rectangle (top portion)
        0,
        0,
        canvas.width,
        canvas.height // destination rectangle
      );

      resolve(canvas.toDataURL("image/png", 1.0));
    };
    img.src = imageDataUrl;
  });
};

// Helper function to parse AI response (for Instagram stories)
export const parseAIResponse = (
  content: string,
  debugLabel: string
): string[] => {
  if (!content) return [];

  console.log(`${debugLabel} Response:`, content);

  let cleanContent = content.trim();
  cleanContent = cleanContent
    .replace(/```json\s*/g, "")
    .replace(/```\s*/g, "");

  const jsonMatch = cleanContent.match(/\[[\s\S]*?\]/);
  if (jsonMatch) {
    cleanContent = jsonMatch[0];
  }

  cleanContent = cleanContent.replace(/.*?(\[[\s\S]*?\]).*/, "$1");

  try {
    const accountNames = JSON.parse(cleanContent);
    if (Array.isArray(accountNames)) {
      const validNames = accountNames.filter(
        (name: unknown) =>
          typeof name === "string" &&
          name.length > 0 &&
          name.length <= 30 &&
          /^[a-zA-Z0-9._]+$/.test(name)
      );
      console.log(`${debugLabel} extracted usernames:`, validNames);
      return validNames;
    }
  } catch (_parseError) {
    console.error(
      `Failed to parse ${debugLabel} response:`,
      cleanContent
    );

    const potentialUsernames =
      content.match(/[a-zA-Z0-9._]{2,30}/g) || [];
    const filteredUsernames = potentialUsernames.filter(
      (name) =>
        name.length >= 2 &&
        name.length <= 30 &&
        /^[a-zA-Z0-9._]+$/.test(name) &&
        ![
          "json",
          "array",
          "example",
          "username",
          "follower",
          "story",
        ].includes(name.toLowerCase())
    );
    console.log(`${debugLabel} fallback extracted:`, filteredUsernames);
    return filteredUsernames;
  }
  return [];
};

// Helper function to parse Instagram post response
export const parseInstagramPostResponse = (content: string): { poster: string, mentions: string[] } => {
  try {
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const result = JSON.parse(jsonMatch[0]);
      return {
        poster: result.poster || "",
        mentions: Array.isArray(result.mentions) ? result.mentions : []
      };
    }
  } catch (error) {
    console.error("Failed to parse Instagram post response:", error);
  }
  return { poster: "", mentions: [] };
};

// Helper function to parse TikTok response
export const parseTikTokResponse = (content: string): { creator: string, mentions: string[] } => {
  try {
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const result = JSON.parse(jsonMatch[0]);
      return {
        creator: result.creator || "",
        mentions: Array.isArray(result.mentions) ? result.mentions : []
      };
    }
  } catch (error) {
    console.error("Failed to parse TikTok response:", error);
  }
  return { creator: "", mentions: [] };
};

// Main function to extract usernames from different platform screenshots
export const extractAccountNamesFromImage = async (
  imageDataUrl: string,
  openai: OpenAI,
  cropTop: number = 165,
  cropBottom: number = 280
): Promise<UsernameExtractionResult> => {
  try {
    // First, detect the platform
    const platformDetection = await detectPlatform(imageDataUrl, openai);
    console.log("Platform detection result:", platformDetection);

    // Process image based on detected platform
    const processedImage = await processImageByPlatform(imageDataUrl, platformDetection.platform, cropTop, cropBottom);

    let usernames: string[] = [];
    let detectedUsername: string | undefined;

    if (platformDetection.platform === 'instagram_story') {
      // Instagram Story processing (existing logic)
      const topCroppedImage = await cropImageTop(imageDataUrl);

      // Analyze top section for story poster
              const topResponse = await openai.chat.completions.create({
          model: "gpt-4o",
        messages: [
          {
            role: "user",
            content: [
              {
                type: "text",
                text: "This is the TOP section of an Instagram story screenshot. Look for the story poster's username which is typically displayed at the top. Return ONLY a JSON array with the story poster's username (without @ symbol). Example: [\"storyowner\"]. If no username is visible, return: []",
              },
              {
                type: "image_url",
                image_url: {
                  url: topCroppedImage,
                },
              },
            ],
          },
        ],
        max_tokens: 100,
      });

      // Analyze full cropped image for follower names
              const fullResponse = await openai.chat.completions.create({
          model: "gpt-4o",
        messages: [
          {
            role: "user",
            content: [
              {
                type: "text",
                text: 'This is a cropped Instagram story screenshot showing follower lists or account names. Extract ALL usernames/account names visible. Return ONLY a valid JSON array of usernames without @ symbols. Example: ["follower1", "follower2", "follower3"]. If no usernames are visible, return: []',
              },
              {
                type: "image_url",
                image_url: {
                  url: processedImage,
                },
              },
            ],
          },
        ],
        max_tokens: 300,
      });

      const storyPoster = parseAIResponse(topResponse.choices[0]?.message?.content?.trim() || "", "Story Poster");
      const followers = parseAIResponse(fullResponse.choices[0]?.message?.content?.trim() || "", "Followers");
      usernames = [...new Set([...storyPoster, ...followers])];

    } else if (platformDetection.platform === 'instagram_post') {
      // Instagram Post processing
      const response = await openai.chat.completions.create({
        model: "gpt-4o",
        messages: [
          {
            role: "user",
            content: [
              {
                type: "text",
                text: `This is an Instagram post screenshot. Extract:
1. The main poster's username (from top-left next to profile picture)
2. Any usernames mentioned in comments or captions

Return ONLY a JSON object with:
- "poster": "username" (main poster)
- "mentions": ["username1", "username2"] (other usernames found)

Example: {"poster": "siaarkalis", "mentions": ["user1", "user2"]}`,
              },
              {
                type: "image_url",
                image_url: {
                  url: processedImage,
                },
              },
            ],
          },
        ],
        max_tokens: 300,
      });

      const content = response.choices[0]?.message?.content?.trim() || "";
      const result = parseInstagramPostResponse(content);
      detectedUsername = result.poster;
      usernames = [result.poster, ...result.mentions].filter(Boolean);

    } else if (platformDetection.platform === 'tiktok') {
      // TikTok processing
      const response = await openai.chat.completions.create({
        model: "gpt-4o",
        messages: [
          {
            role: "user",
            content: [
              {
                type: "text",
                text: `This is a TikTok screenshot. Extract:
1. The main creator's username (bold text to left of red "Follow" button)
2. Any usernames mentioned in comments or captions

Return ONLY a JSON object with:
- "creator": "username" (main creator)
- "mentions": ["username1", "username2"] (other usernames found)

Example: {"creator": "siaarkalis", "mentions": ["user1", "user2"]}`,
              },
              {
                type: "image_url",
                image_url: {
                  url: processedImage,
                },
              },
            ],
          },
        ],
        max_tokens: 300,
      });

      const content = response.choices[0]?.message?.content?.trim() || "";
      const result = parseTikTokResponse(content);
      detectedUsername = result.creator;
      usernames = [result.creator, ...result.mentions].filter(Boolean);
    }

    // Use detected username from platform detection if available
    if (platformDetection.username && !detectedUsername) {
      detectedUsername = platformDetection.username;
    }

          console.log("All extracted usernames:", usernames);
      return { usernames, detectedUsername, platform: platformDetection.platform };
    } catch (error) {
      console.error("Error extracting account names:", error);
      return { usernames: [], detectedUsername: undefined, platform: 'instagram_story' };
    }
}; 