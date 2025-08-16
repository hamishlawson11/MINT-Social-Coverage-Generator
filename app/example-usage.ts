// Example usage of the new platform detection functionality

import { 
  ScreenshotPlatform, 
  extractAccountNamesFromImage,
  detectPlatform,
  processImageByPlatform 
} from "./platformDetection";
import OpenAI from "openai";

// Define the ProcessedImage interface to match the main component
interface ProcessedImage {
  file: File;
  dataUrl: string;
  originalDataUrl?: string;
  extractedNames: string[];
  followerData: Array<{
    name: string;
    exactCount: number | null;
    uiDisplay: string | null;
    error?: string;
    accountName?: string;
    isVerified?: boolean;
    isPrivate?: boolean;
    followingCount?: number | null;
    postsCount?: number | null;
  }>;
  platform?: ScreenshotPlatform;
  detectedUsername?: string;
}

// Example function showing how to use the new platform detection
export async function processScreenshotExample(imageDataUrl: string, apiKey: string) {
  try {
    // Initialize OpenAI
    const openai = new OpenAI({
      apiKey: apiKey,
      dangerouslyAllowBrowser: true,
    });

    // Step 1: Detect the platform
    const platformDetection = await detectPlatform(imageDataUrl, openai);
    console.log("Detected platform:", platformDetection.platform);
    console.log("Confidence:", platformDetection.confidence);
    console.log("Detected username:", platformDetection.username);

    // Step 2: Process image based on platform
    const processedImage = await processImageByPlatform(
      imageDataUrl, 
      platformDetection.platform,
      165, // cropTop
      280  // cropBottom
    );

    // Step 3: Extract usernames using platform-specific logic
    const result = await extractAccountNamesFromImage(
      imageDataUrl,
      openai,
      165, // cropTop
      280  // cropBottom
    );

    console.log("Extracted usernames:", result.usernames);
    console.log("Main username:", result.detectedUsername);

    return {
      platform: platformDetection.platform,
      usernames: result.usernames,
      mainUsername: result.detectedUsername,
      processedImage: processedImage
    };

  } catch (error) {
    console.error("Error processing screenshot:", error);
    throw error;
  }
}

// Example of how to handle different platforms
export function getPlatformInfo(platform: ScreenshotPlatform) {
  switch (platform) {
    case 'instagram_story':
      return {
        name: 'Instagram Story',
        needsCropping: true,
        usernameLocation: 'Top of screen',
        description: 'Mobile vertical format, needs cropping'
      };
    
    case 'instagram_post':
      return {
        name: 'Instagram Post',
        needsCropping: false,
        usernameLocation: 'Top-left next to profile picture',
        description: 'Horizontal layout with blue Follow button'
      };
    
    case 'instagram_reel':
      return {
        name: 'Instagram Reel',
        needsCropping: false,
        usernameLocation: 'Top-left next to profile picture',
        description: 'Horizontal layout with mute button overlay in video content'
      };
    
    case 'tiktok':
      return {
        name: 'TikTok',
        needsCropping: false,
        usernameLocation: 'Left of red Follow button',
        description: 'Vertical format with red Follow button'
      };
    
    case 'facebook_post':
      return {
        name: 'Facebook Post',
        needsCropping: false,
        usernameLocation: 'Top-left next to profile picture',
        description: 'Like Comment Share buttons, domain link below image, article headline'
      };
    
    default:
      return {
        name: 'Unknown',
        needsCropping: false,
        usernameLocation: 'Unknown',
        description: 'Unknown platform'
      };
  }
}

// Example of how to update the main component's image processing
export function updateImageProcessing(images: ProcessedImage[], setImages: React.Dispatch<React.SetStateAction<ProcessedImage[]>>) {
  // This would replace the existing onDrop logic
  const onDrop = (acceptedFiles: File[]) => {
    const imageFiles = acceptedFiles.filter((file) =>
      file.type.startsWith("image/")
    );

    imageFiles.forEach((file) => {
      const reader = new FileReader();
      reader.onload = async () => {
        const originalDataUrl = reader.result as string;
        
        // Initialize with default values (will be updated during processing)
        setImages((prev: ProcessedImage[]) => [
          ...prev,
          {
            file,
            dataUrl: originalDataUrl, // Start with original, will be processed later
            originalDataUrl,
            extractedNames: [],
            followerData: [],
            platform: 'instagram_story' as ScreenshotPlatform, // Default platform
            detectedUsername: undefined,
          },
        ]);
      };
      reader.readAsDataURL(file);
    });
  };

  return onDrop;
}

// Example of how to update the main analysis function
export async function analyzeImageWithPlatformDetection(
  imageDataUrl: string, 
  apiKey: string,
  setCurrentStep: (step: string) => void
) {
  try {
    setCurrentStep("Detecting platform and analyzing image...");

    const openai = new OpenAI({
      apiKey: apiKey,
      dangerouslyAllowBrowser: true,
    });

    // Use the new platform-aware extraction
    const result = await extractAccountNamesFromImage(
      imageDataUrl,
      openai,
      165, // cropTop
      280  // cropBottom
    );

    return {
      usernames: result.usernames,
      detectedUsername: result.detectedUsername
    };

  } catch (error) {
    console.error("Error analyzing image:", error);
    setCurrentStep("Error analyzing image");
    return {
      usernames: [],
      detectedUsername: undefined
    };
  }
} 