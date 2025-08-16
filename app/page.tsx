"use client";

import { useState, useCallback, useEffect } from "react";
import { useDropzone } from "react-dropzone";
import jsPDF from "jspdf";
import OpenAI from "openai";
import type { ScreenshotPlatform } from "./platformDetection";
// Removed ScrapFly SDK - using direct API calls instead

interface FollowerData {
  name: string;
  exactCount: number | null;
  uiDisplay: string | null;
  error?: string;
  accountName?: string;
  isVerified?: boolean;
  isPrivate?: boolean;
  followingCount?: number | null;
  postsCount?: number | null;
}

interface ProcessedImage {
  file: File;
  dataUrl: string;
  originalDataUrl?: string; // Store original high-res image
  extractedNames: string[];
  followerData: FollowerData[];
  platform?: ScreenshotPlatform; // New field for platform detection
  detectedUsername?: string; // Store the main username detected
}

export default function Home() {
  const [images, setImages] = useState<ProcessedImage[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [currentStep, setCurrentStep] = useState<string>("");
  const [apiKey, setApiKey] = useState<string>("");
  const [brightdataKey, setBrightdataKey] = useState<string>("");
  const [cropTop, setCropTop] = useState<number>(165);
  const [cropBottom, setCropBottom] = useState<number>(280);
  const [pdfDate, setPdfDate] = useState<string>("");
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  
  // PDF Compression Settings - MAXIMUM QUALITY
  const [pdfQuality, setPdfQuality] = useState<number>(1.0); // JPEG quality (0.1-1.0) - absolute maximum
  const [pdfScale, setPdfScale] = useState<number>(10); // Canvas scaling factor (2-12) - ultra-high resolution
  const [selectedImageModal, setSelectedImageModal] = useState<{
    dataUrl: string;
    index: number;
  } | null>(null);

  // Handle ESC key to close modals
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (selectedImageModal) {
          setSelectedImageModal(null);
        } else if (isSettingsModalOpen) {
          setIsSettingsModalOpen(false);
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [selectedImageModal, isSettingsModalOpen]);

  // Load API keys from environment variables or localStorage fallback
  useEffect(() => {
    if (typeof window !== "undefined") {
      // Try to get from environment variables first (for development)
      const envOpenAIKey = process.env.NEXT_PUBLIC_OPENAI_API_KEY;
      const envBrightDataKey = process.env.NEXT_PUBLIC_BRIGHTDATA_API_KEY;
      
      // Fallback to localStorage if environment variables not set
      const savedOpenAIKey = envOpenAIKey || localStorage.getItem("openai-api-key");
      const savedBrightDataKey = envBrightDataKey || localStorage.getItem("brightdata-api-key");
      const savedPdfQuality = localStorage.getItem("pdf-quality");
      const savedPdfScale = localStorage.getItem("pdf-scale");

      if (savedOpenAIKey) {
        setApiKey(savedOpenAIKey);
      }
      if (savedBrightDataKey) {
        setBrightdataKey(savedBrightDataKey);
      }
      if (savedPdfQuality) {
        setPdfQuality(parseFloat(savedPdfQuality));
      }
      if (savedPdfScale) {
        setPdfScale(parseInt(savedPdfScale));
      }
    }
  }, []);

  // Save OpenAI API key to localStorage whenever it changes (for user overrides)
  useEffect(() => {
    if (typeof window !== "undefined") {
      if (apiKey) {
        localStorage.setItem("openai-api-key", apiKey);
      } else {
        localStorage.removeItem("openai-api-key");
      }
    }
  }, [apiKey]);

  // Save BrightData API key to localStorage whenever it changes (for user overrides)
  useEffect(() => {
    if (typeof window !== "undefined") {
      if (brightdataKey) {
        localStorage.setItem("brightdata-api-key", brightdataKey);
      } else {
        localStorage.removeItem("brightdata-api-key");
      }
    }
  }, [brightdataKey]);

  // Save PDF compression settings to localStorage
  useEffect(() => {
    if (typeof window !== "undefined") {
      localStorage.setItem("pdf-quality", pdfQuality.toString());
    }
  }, [pdfQuality]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      localStorage.setItem("pdf-scale", pdfScale.toString());
    }
  }, [pdfScale]);



  const onDrop = useCallback(
    (acceptedFiles: File[]) => {
      const imageFiles = acceptedFiles.filter((file) =>
        file.type.startsWith("image/")
      );

      imageFiles.forEach((file) => {
        const reader = new FileReader();
        reader.onload = async () => {
          const originalDataUrl = reader.result as string;
          
          // Initialize with original image - will be processed based on platform detection
          setImages((prev) => [
            ...prev,
            {
              file,
              dataUrl: originalDataUrl, // Start with original, will be processed later
              originalDataUrl,
              extractedNames: [],
              followerData: [],
              platform: 'instagram_story' as ScreenshotPlatform, // Default platform
            },
          ]);
        };
        reader.readAsDataURL(file);
      });
    },
    []
  );

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: {
      "image/*": [".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp"],
    },
    multiple: true,
  });










  const lookupFollowerCount = async (
    username: string,
    platform?: string
  ): Promise<{
    exactCount: number | null;
    uiDisplay: string | null;
    accountName?: string;
    isVerified?: boolean;
    isPrivate?: boolean;
    followingCount?: number | null;
    postsCount?: number | null;
  } | null> => {
    try {
      const response = await fetch("/api/followers", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          username,
          platform,
          brightdataKey,
          openaiKey: apiKey,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || "Failed to fetch follower count");
      }

      const data = await response.json();

      if (data.source === "mock") {
        console.log(
          `Mock data for @${username}: ${data.followerCount} followers`
        );
        return {
          exactCount: data.followerCount,
          uiDisplay: null,
          accountName: username,
          isVerified: false,
          isPrivate: false,
          followingCount: null,
          postsCount: null,
        };
      } else {
        console.log(`Real data for @${username}:`);
        console.log(`  Exact count: ${data.exactCount}`);
        console.log(`  UI display: ${data.uiDisplay}`);
        console.log(`  Account name: ${data.accountName}`);
        console.log(`  Verified: ${data.isVerified}`);
        console.log(`  Private: ${data.isPrivate}`);
        return {
          exactCount: data.exactCount,
          uiDisplay: data.uiDisplay,
          accountName: data.accountName,
          isVerified: data.isVerified,
          isPrivate: data.isPrivate,
          followingCount: data.followingCount,
          postsCount: data.postsCount,
        };
      }
    } catch (error) {
      console.error("Error looking up follower count for", username, error);
      return null;
    }
  };

  const processImages = async () => {
    if (images.length === 0) return;

    setIsProcessing(true);

    try {
      // Import platform detection functions
      const { extractAccountNamesFromImage: platformExtract, processImageByPlatform } = await import('./platformDetection');
      
      const openai = new OpenAI({
        apiKey: apiKey,
        dangerouslyAllowBrowser: true,
      });

      // Process ALL images for platform detection
      setCurrentStep(`Processing ${images.length} images for platform detection...`);
      
      const updatedImages = await Promise.all(
        images.map(async (image, index) => {
          setCurrentStep(`Processing image ${index + 1}/${images.length}...`);
          
          // Extract account names and detect platform for each image
          const result = await platformExtract(image.dataUrl, openai, cropTop, cropBottom);
          const extractedNames = result.usernames;
          
          console.log(`Image ${index + 1} platform detection result:`, result);
          console.log(`Image ${index + 1} detected platform:`, result.platform);
          
          // Additional fallback: Check image dimensions
          const finalPlatform = result.platform;
          
          // Simple dimension check for wide images (likely Instagram posts or reels)
          const img = new Image();
          await new Promise<void>((resolve) => {
            img.onload = () => {
              const isWide = img.width > img.height;
              console.log(`Image ${index + 1} dimensions: ${img.width}x${img.height}, isWide: ${isWide}`);
              console.log(`Image ${index + 1} current platform: ${finalPlatform}`);
              if (isWide && finalPlatform === 'instagram_story') {
                // For wide images, we can't determine if it's a post or reel from dimensions alone
                // The AI detection should have already determined this based on the mute button
                console.log(`Image ${index + 1} dimension fallback: Wide image detected, but keeping AI-detected platform`);
              }
              console.log(`Image ${index + 1} final platform after dimension check: ${finalPlatform}`);
              resolve();
            };
            img.onerror = () => resolve();
            img.src = image.dataUrl;
          });
          
          // Platform detection complete - use detected platform
          console.log(`Image ${index + 1} final platform detection: ${finalPlatform}`);
          
          // Process image based on detected platform
          const processedImage = await processImageByPlatform(image.dataUrl, finalPlatform || 'instagram_story', cropTop, cropBottom);
          
          return {
            ...image,
            dataUrl: processedImage, // Use processed image (cropped or not based on platform)
            extractedNames: index === 0 ? extractedNames : [], // Only extract names from first image
            followerData: [],
            platform: finalPlatform, // Use the detected platform for each image
            detectedUsername: index === 0 ? result.detectedUsername : undefined // Only detect username from first image
          };
        })
      );
      
      // Update all images with their platform information
      setImages(updatedImages);

      // Look up follower counts only for the first image and first username
      setCurrentStep(`Looking up follower data...`);
      const followerData: FollowerData[] = [];

      if (updatedImages[0]?.extractedNames?.length > 0) {
        const name = updatedImages[0].extractedNames[0]; // Only process the first username
        const platform = updatedImages[0].platform; // Use platform from first image
        const displayName = platform === 'facebook_post' ? name : `@${name}`;
        setCurrentStep(`Looking up ${displayName}...`);
        const followerInfo = await lookupFollowerCount(name, platform);
        if (followerInfo) {
          followerData.push({
            name,
            exactCount: followerInfo.exactCount,
            uiDisplay: followerInfo.uiDisplay,
            accountName: followerInfo.accountName,
            isVerified: followerInfo.isVerified,
            isPrivate: followerInfo.isPrivate,
            followingCount: followerInfo.followingCount,
            postsCount: followerInfo.postsCount,
            error:
              followerInfo.exactCount === null &&
              followerInfo.uiDisplay === null
                ? "Could not fetch data"
                : undefined,
          });
        } else {
          followerData.push({
            name,
            exactCount: null,
            uiDisplay: null,
            error: "Could not fetch data",
          });
        }
      }

      // Update the first image with follower data
      setImages((prev) =>
        prev.map((img, index) =>
          index === 0 ? { ...img, followerData } : img
        )
      );

      setCurrentStep("Analysis complete!");
    } catch (error) {
      console.error("Processing error:", error);
    } finally {
      setIsProcessing(false);
      setCurrentStep("");
    }
  };

  const generatePDF = async () => {
    const pdf = new jsPDF();
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();

    // Get date for PDF - use custom date if set, otherwise current date
    const getDisplayDate = () => {
      if (pdfDate) {
        // Format the custom date
        const customDate = new Date(pdfDate);
        return customDate.toLocaleDateString("en-US", {
          day: "numeric",
          month: "long",
          year: "numeric",
        });
      }
      // Default to current date
      return new Date().toLocaleDateString("en-US", {
        day: "numeric",
        month: "long",
        year: "numeric",
      });
    };

    // All images are from the same user - get user info from first image only
    const firstImage = images[0];
    let userName = "user";
    let followerCount = "N/A";

    if (firstImage?.followerData?.length > 0) {
      userName = firstImage.followerData[0].name;
      followerCount =
        firstImage.followerData[0].exactCount?.toLocaleString() || "N/A";
    } else if (firstImage?.extractedNames?.length > 0) {
      userName = firstImage.extractedNames[0];
    }

    // Helper function to add header to each page
    const addHeader = async () => {
      // Header - MINT Logo
      try {
        // Load the MINT logo
        const logoImg = new Image();
        await new Promise<void>((resolve, reject) => {
          logoImg.onload = () => {
            try {
              const logoWidth = 20;
              const logoHeight = 20;
              const logoX = (pageWidth - logoWidth) / 2;
              const logoY = 20;

              // Create high-resolution canvas for logo
              const logoCanvas = document.createElement("canvas");
              const logoCtx = logoCanvas.getContext("2d")!;
              const scale = 8; // 4x resolution for crisp logo
              logoCanvas.width = logoWidth * scale;
              logoCanvas.height = logoHeight * scale;
              logoCtx.scale(scale, scale);

              // Enable high-quality rendering
              logoCtx.imageSmoothingEnabled = true;
              logoCtx.imageSmoothingQuality = "high";

              logoCtx.drawImage(logoImg, 0, 0, logoWidth, logoHeight);

              const logoData = logoCanvas.toDataURL("image/png", 1.0);
              pdf.addImage(
                logoData,
                "PNG",
                logoX,
                logoY,
                logoWidth,
                logoHeight
              );
              resolve();
            } catch (error) {
              reject(error);
            }
          };
          logoImg.onerror = () => reject(new Error("Logo load failed"));
          logoImg.src = "/mint-logo.png";
        });
      } catch (error) {
        console.error("Error loading logo, using text fallback:", error);
        // Fallback to text if logo fails
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(24);
        pdf.text("MINT", pageWidth / 2, 50, { align: "center" });
      }

      // Date (much closer to logo)
      const currentDate = getDisplayDate();
      pdf.setFontSize(10);
      pdf.text(`Date: ${currentDate}`, pageWidth / 2, 50, {
        align: "center",
      });

      // Social Media Handle (tight spacing) - with clickable link
      pdf.setFontSize(10);
      const handleText = "Social Media Handle: ";
      // For Facebook pages, don't add @ symbol; for others, add @
      const usernameText = firstImage?.platform === 'facebook_post' ? userName : `@${userName}`;
      const fullText = handleText + usernameText;

      // Calculate text width for positioning
      const handleWidth = pdf.getTextWidth(handleText);
      const usernameWidth = pdf.getTextWidth(usernameText);
      const totalWidth = pdf.getTextWidth(fullText);

      const textStartX = (pageWidth - totalWidth) / 2;
      const usernameStartX = textStartX + handleWidth;

      // Draw regular text
      pdf.setTextColor(0, 0, 0);
      pdf.text(handleText, textStartX, 57);

      // Draw username as clickable link in blue
      pdf.setTextColor(0, 100, 200); // Blue color for link
      pdf.text(usernameText, usernameStartX, 57);

      // Add clickable link based on platform
      let socialUrl;
      if (firstImage?.platform === 'facebook_post') {
        socialUrl = `https://www.facebook.com/${userName}/`;
      } else if (firstImage?.platform === 'tiktok') {
        socialUrl = `https://www.tiktok.com/@${userName}`;
      } else {
        // Default to Instagram for instagram_post, instagram_story, instagram_reel
        socialUrl = `https://www.instagram.com/${userName}/`;
      }
      
      pdf.link(usernameStartX, 57 - 8, usernameWidth, 10, {
        url: socialUrl,
      });

      // Reset text color
      pdf.setTextColor(0, 0, 0);

      // Followers (tight spacing)
      pdf.setFontSize(10);
      pdf.text(`Followers: ${followerCount}`, pageWidth / 2, 64, {
        align: "center",
      });
    };

    // Process each image on its own page
    for (let i = 0; i < images.length; i++) {
      if (i > 0) {
        pdf.addPage();
      }

      // Add header to each page
      await addHeader();

      // Calculate single image layout (much larger now)
      const startY = 85;
      const margin = 20;
      const availableHeight = pageHeight - startY - margin;
      const availableWidth = pageWidth - margin * 2;

      // Center the image on the page
      const maxImageWidth = availableWidth;
      const maxImageHeight = availableHeight;

      const image = images[i];

      try {
        // Create a promise to handle image loading
        await new Promise<void>((resolve, reject) => {
          const img = new Image();

          img.onload = () => {
            try {
              // Log image dimensions for verification
              console.log(
                `PDF Image ${i + 1}: ${img.width}x${img.height}px (using ${
                  image.originalDataUrl ? "original high-res" : "processed"
                } version)`
              );

              // Create high-resolution canvas
              const canvas = document.createElement("canvas");
              const ctx = canvas.getContext("2d")!;

              // Check platform to determine if cropping is needed
              const shouldCrop = image.platform === 'instagram_story';
              console.log(`PDF processing: platform=${image.platform}, shouldCrop=${shouldCrop}`);

              if (shouldCrop) {
                // Crop settings (using state values) - ONLY for Instagram stories
                const croppedHeight = img.height - cropTop - cropBottom;

                // If image is too small to crop, use full image
                if (croppedHeight <= 0) {
                  console.log("Image too small to crop, using full image");
                  // Use full image if can't crop
                  const aspectRatio = img.width / img.height;
                  let finalWidth = maxImageWidth;
                  let finalHeight = maxImageHeight;

                  if (aspectRatio > maxImageWidth / maxImageHeight) {
                    finalHeight = finalWidth / aspectRatio;
                  } else {
                    finalWidth = finalHeight * aspectRatio;
                  }

                  const centerX = margin + (maxImageWidth - finalWidth) / 2;
                  const centerY = startY + (maxImageHeight - finalHeight) / 2;

                  // Optimized rendering with compression settings
                  const scale = pdfScale; // Use user-defined scale
                  canvas.width = finalWidth * scale;
                  canvas.height = finalHeight * scale;
                  ctx.scale(scale, scale);
                  ctx.imageSmoothingEnabled = true;
                  ctx.imageSmoothingQuality = "high";
                  ctx.drawImage(img, 0, 0, finalWidth, finalHeight);

                  // Use PNG for lossless maximum quality (when quality is 100%)
                  const imageData = pdfQuality === 1.0 ? canvas.toDataURL("image/png") : canvas.toDataURL("image/jpeg", pdfQuality);
                  pdf.addImage(
                    imageData,
                    pdfQuality === 1.0 ? "PNG" : "JPEG",
                    centerX,
                    centerY,
                    finalWidth,
                    finalHeight
                  );
                } else {
                  console.log("Cropping Instagram story for PDF");
                  // Crop the image at full resolution
                  const croppedAspectRatio = img.width / croppedHeight;
                  let finalWidth = maxImageWidth;
                  let finalHeight = maxImageHeight;

                  if (croppedAspectRatio > maxImageWidth / maxImageHeight) {
                    finalHeight = finalWidth / croppedAspectRatio;
                  } else {
                    finalWidth = finalHeight * croppedAspectRatio;
                  }

                  const centerX = margin + (maxImageWidth - finalWidth) / 2;
                  const centerY = startY + (maxImageHeight - finalHeight) / 2;

                  // Maximum quality rendering with crop and compression settings
                  const scale = Math.max(pdfScale, 10); // Stories need absolute maximum scale for crystal-clear text after cropping
                  canvas.width = finalWidth * scale;
                  canvas.height = finalHeight * scale;
                  ctx.scale(scale, scale);
                  ctx.imageSmoothingEnabled = true;
                  ctx.imageSmoothingQuality = "high";

                  // Draw the cropped portion of the original high-res image
                  ctx.drawImage(
                    img,
                    0,
                    cropTop,
                    img.width,
                    croppedHeight, // source: crop from original
                    0,
                    0,
                    finalWidth,
                    finalHeight // destination: fit to final size
                  );

                  // Use PNG for lossless maximum quality (when quality is 100%)
                  const imageData = pdfQuality === 1.0 ? canvas.toDataURL("image/png") : canvas.toDataURL("image/jpeg", pdfQuality);
                  pdf.addImage(
                    imageData,
                    pdfQuality === 1.0 ? "PNG" : "JPEG",
                    centerX,
                    centerY,
                    finalWidth,
                    finalHeight
                  );
                }
              } else {
                console.log("No cropping needed for PDF - using full image");
                // No cropping needed for Instagram posts and TikTok - use full image
                const aspectRatio = img.width / img.height;
                let finalWidth = maxImageWidth;
                let finalHeight = maxImageHeight;

                if (aspectRatio > maxImageWidth / maxImageHeight) {
                  finalHeight = finalWidth / aspectRatio;
                } else {
                  finalWidth = finalHeight * aspectRatio;
                }

                const centerX = margin + (maxImageWidth - finalWidth) / 2;
                const centerY = startY + (maxImageHeight - finalHeight) / 2;

                // Optimized rendering with compression settings
                const scale = pdfScale; // Use user-defined scale
                canvas.width = finalWidth * scale;
                canvas.height = finalHeight * scale;
                ctx.scale(scale, scale);
                ctx.imageSmoothingEnabled = true;
                ctx.imageSmoothingQuality = "high";
                ctx.drawImage(img, 0, 0, finalWidth, finalHeight);

                // Use JPEG with quality setting for better compression
                const imageData = canvas.toDataURL("image/jpeg", pdfQuality);
                pdf.addImage(
                  imageData,
                  "JPEG",
                  centerX,
                  centerY,
                  finalWidth,
                  finalHeight
                );
              }

              resolve();
            } catch (error) {
              console.error("Error processing image:", error);
              reject(error);
            }
          };

          img.onerror = () => {
            console.error("Error loading image");
            reject(new Error("Image load failed"));
          };

          // Always use original high-res image for PDF
          img.src = image.originalDataUrl || image.dataUrl;
        });
      } catch (error) {
        console.error("Error adding image to PDF:", error);
        // Add placeholder rectangle if image fails
        const centerX = margin + (maxImageWidth - 100) / 2;
        const centerY = startY + (maxImageHeight - 50) / 2;
        pdf.setDrawColor(200, 200, 200);
        pdf.setFillColor(240, 240, 240);
        pdf.rect(centerX, centerY, 100, 50, "F");
        pdf.setFontSize(10);
        pdf.setTextColor(100, 100, 100);
        pdf.text("Image Error", centerX + 50, centerY + 25, {
          align: "center",
        });
        pdf.setTextColor(0, 0, 0); // Reset text color
      }
    }

    // Generate filename in requested format: "YYYYMMDD - @handle - [clipping number] x [platform type] - Reach:[follower_amount].pdf"
    const getFormattedDate = () => {
      const dateToUse = pdfDate ? new Date(pdfDate) : new Date();
      return dateToUse.toISOString().slice(0, 10).replace(/-/g, "");
    };

    // Determine platform type for filename based on the first image's platform
    const getPlatformType = () => {
      const firstImage = images[0];
      if (!firstImage?.platform) return "social media";
      
      switch (firstImage.platform) {
        case 'instagram_story':
          return "Instagram story";
        case 'instagram_post':
          // If multiple images, it's a carousel; if single image, it's a post
          return images.length > 1 ? "Instagram carousel" : "Instagram post";
        case 'instagram_reel':
          // If multiple images, it's a carousel; if single image, it's a reel
          return images.length > 1 ? "Instagram carousel" : "Instagram reel";
        case 'tiktok':
          return "TikTok";
        case 'facebook_post':
          // Facebook posts are always counted as 1, regardless of multiple screenshots
          return "Facebook post";
        default:
          return "social media";
      }
    };

    const formattedDate = getFormattedDate();
    // For Instagram carousels and Facebook posts, count as 1 even if multiple screenshots
    const platformType = getPlatformType();
    const clippingCount = (images.length > 1 && (platformType === "Instagram carousel" || platformType === "Facebook post")) ? 1 : images.length;
    // For Facebook pages, don't add @ symbol in filename; for others, add @
    const displayName = firstImage?.platform === 'facebook_post' ? userName : `@${userName}`;
    const fileName = `${formattedDate} - ${displayName} - ${clippingCount} x ${platformType} - Reach:${followerCount}.pdf`;

    pdf.save(fileName);
  };

  const startNewClipping = () => {
    // Reset everything except API keys and compression settings
    setImages([]);
    setIsProcessing(false);
    setCurrentStep("");
    setPdfDate("");
    
    // Keep API keys and compression settings intact
    // Only clear the PDF date from localStorage
    if (typeof window !== "undefined") {
      localStorage.removeItem("pdf-date");
    }
  };

  const resetAll = () => {
    // Full reset including API keys (keep for settings modal)
    setImages([]);
    setIsProcessing(false);
    setCurrentStep("");
    setPdfDate("");
    setApiKey("");
    setBrightdataKey("");
    
    // Reset compression settings to defaults
    setPdfQuality(1.0);
    setPdfScale(10);

    // Clear all settings from localStorage
    if (typeof window !== "undefined") {
      localStorage.removeItem("openai-api-key");
      localStorage.removeItem("brightdata-api-key");
      localStorage.removeItem("pdf-date");
      localStorage.removeItem("pdfQuality");
      localStorage.removeItem("pdfScale");
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-purple-50 to-blue-50 p-8">
      <div className="max-w-6xl mx-auto">
        <div className="text-center mb-8">
          <div className="flex justify-between items-start mb-4">
            <div className="flex-1"></div>
            <div className="flex-1">
              <h1 className="text-4xl font-bold text-gray-900">
                Social Coverage Clipping Tool
              </h1>
            </div>
            <div className="flex-1 flex justify-end">
              <button
                onClick={() => setIsSettingsModalOpen(true)}
                className={`px-4 py-2 rounded-lg font-medium transition-colors flex items-center gap-2 ${
                  apiKey
                    ? "bg-green-100 hover:bg-green-200 text-green-700"
                    : "bg-gray-100 hover:bg-gray-200 text-gray-700"
                }`}
              >
                ⚙️ Settings
                {apiKey && <span className="text-green-600">✓</span>}
              </button>
            </div>
          </div>
          <p className="text-gray-600 text-lg">
            Upload social coverage screenshots to extract follower names and
            generate reports
          </p>
        </div>

        {/* Settings Modal */}
        {isSettingsModalOpen && (
          <div
            className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setIsSettingsModalOpen(false);
              }
            }}
          >
            <div className="bg-white rounded-lg shadow-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
              <div className="p-6">
                {/* Modal Header */}
                <div className="flex justify-between items-center mb-6">
                  <h2 className="text-2xl font-bold text-gray-900">Settings</h2>
                  <button
                    onClick={() => setIsSettingsModalOpen(false)}
                    className="text-gray-400 hover:text-gray-600 text-xl font-bold w-8 h-8 flex items-center justify-center rounded-full hover:bg-gray-100"
                  >
                    ×
                  </button>
                </div>

                {/* API Configuration */}
                <div className="mb-6">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-lg font-semibold text-gray-900">
                      API Configuration
                    </h3>
                    <div className="text-xs text-green-600 bg-green-50 px-2 py-1 rounded-full">
                      Auto-saved locally
                    </div>
                  </div>
                  <div className="space-y-4">
                    <div>
                      <label
                        htmlFor="apiKey"
                        className="block text-sm font-medium text-gray-700 mb-2"
                      >
                        OpenAI API Key *
                      </label>
                      <input
                        type="password"
                        id="apiKey"
                        value={apiKey}
                        onChange={(e) => setApiKey(e.target.value)}
                        placeholder="sk-..."
                        className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                      />
                      <p className="mt-2 text-sm text-gray-500">
                        Required for AI image analysis. Get one at{" "}
                        <a
                          href="https://platform.openai.com/api-keys"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-blue-600 hover:underline"
                        >
                          platform.openai.com
                        </a>
                      </p>
                    </div>
                    <div>
                      <label
                        htmlFor="brightdataKey"
                        className="block text-sm font-medium text-gray-700 mb-2"
                      >
                        BrightData API Key (Optional)
                      </label>
                      <input
                        type="password"
                        id="brightdataKey"
                        value={brightdataKey}
                        onChange={(e) => setBrightdataKey(e.target.value)}
                        placeholder="Enter your BrightData API key..."
                        className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                      />
                      <p className="mt-2 text-sm text-gray-500">
                        For real Instagram follower counts. Get one at{" "}
                        <a
                          href="https://brightdata.com"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-blue-600 hover:underline"
                        >
                          brightdata.com
                        </a>{" "}
                        (without this, mock data will be used)
                      </p>
                    </div>
                  </div>
                </div>

                {/* Image Crop Settings */}
                <div className="mb-6">
                  <h3 className="text-lg font-semibold text-gray-900 mb-4">
                    Image Crop Settings
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor="cropTop"
                        className="block text-sm font-medium text-gray-700 mb-2"
                      >
                        Crop Top (pixels)
                      </label>
                      <input
                        type="number"
                        id="cropTop"
                        value={cropTop}
                        onChange={(e) => setCropTop(Number(e.target.value))}
                        min="0"
                        className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                      />
                      <p className="mt-1 text-xs text-gray-500">
                        Pixels to crop from the top of images
                      </p>
                    </div>
                    <div>
                      <label
                        htmlFor="cropBottom"
                        className="block text-sm font-medium text-gray-700 mb-2"
                      >
                        Crop Bottom (pixels)
                      </label>
                      <input
                        type="number"
                        id="cropBottom"
                        value={cropBottom}
                        onChange={(e) => setCropBottom(Number(e.target.value))}
                        min="0"
                        className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                      />
                      <p className="mt-1 text-xs text-gray-500">
                        Pixels to crop from the bottom of images
                      </p>
                    </div>
                  </div>
                  <div className="mt-4 p-3 bg-blue-50 rounded-lg border border-blue-200">
                    <p className="text-blue-800 text-sm">
                      <strong>Tip:</strong> Adjust these values to fine-tune
                      which part of your Instagram screenshots are analyzed and
                      included in the PDF. Higher values crop more content.
                    </p>
                  </div>
                </div>

                {/* PDF Compression Settings */}
                <div className="mb-6">
                  <h3 className="text-lg font-semibold text-gray-900 mb-4">
                    PDF Compression Settings
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor="pdfQuality"
                        className="block text-sm font-medium text-gray-700 mb-2"
                      >
                        Image Quality: {Math.round(pdfQuality * 100)}%
                      </label>
                      <input
                        type="range"
                        id="pdfQuality"
                        value={pdfQuality}
                        onChange={(e) => setPdfQuality(Number(e.target.value))}
                        min="0.6"
                        max="0.98"
                        step="0.02"
                        className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer slider"
                      />
                      <div className="flex justify-between text-xs text-gray-500 mt-1">
                        <span>60% (Smaller)</span>
                        <span>98% (Clearest)</span>
                      </div>
                    </div>
                    <div>
                      <label
                        htmlFor="pdfScale"
                        className="block text-sm font-medium text-gray-700 mb-2"
                      >
                        Resolution Scale: {pdfScale}x
                      </label>
                      <input
                        type="range"
                        id="pdfScale"
                        value={pdfScale}
                        onChange={(e) => setPdfScale(Number(e.target.value))}
                        min="2"
                        max="12"
                        step="1"
                        className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer slider"
                      />
                      <div className="flex justify-between text-xs text-gray-500 mt-1">
                        <span>2x (Smaller)</span>
                        <span>12x (Ultra-Sharp)</span>
                      </div>
                    </div>
                  </div>
                  <div className="mt-4 p-3 bg-green-50 rounded-lg border border-green-200">
                    <p className="text-green-800 text-sm">
                      <strong>💡 Quality Presets:</strong><br/>
                      • <strong>Maximum (Default):</strong> 100% quality + 10x scale (absolute maximum clarity)<br/>
                      • <strong>Ultra-Sharp:</strong> 98% quality + 8x scale (excellent clarity, moderate size)<br/>
                      • <strong>Balanced:</strong> 90% quality + 6x scale (good clarity, smaller files)
                    </p>
                  </div>
                  <div className="mt-2 p-3 bg-yellow-50 rounded-lg border border-yellow-200">
                    <p className="text-yellow-800 text-sm">
                      <strong>⚡ Performance:</strong> Lower settings generate PDFs faster and use less memory. Higher settings provide maximum quality but larger files.
                    </p>
                  </div>
                </div>



                {/* Modal Footer */}
                <div className="flex justify-between items-center pt-4 border-t border-gray-200">
                  {/* Left side - Reset All button */}
                  <button
                    onClick={() => {
                      resetAll();
                      setIsSettingsModalOpen(false);
                    }}
                    className="bg-red-500 hover:bg-red-600 text-white px-4 py-2 rounded-lg font-medium transition-colors"
                  >
                    🗑️ Reset All
                  </button>
                  
                  {/* Right side - Cancel/Save buttons */}
                  <div className="flex gap-3">
                    <button
                      onClick={() => setIsSettingsModalOpen(false)}
                      className="px-4 py-2 text-gray-600 hover:text-gray-800 font-medium"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={() => setIsSettingsModalOpen(false)}
                      className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2 rounded-lg font-medium transition-colors"
                    >
                      Save Settings
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Full Size Image Modal */}
        {selectedImageModal && (
          <div
            className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setSelectedImageModal(null);
              }
            }}
          >
            <div className="relative max-w-sm mx-auto">
              {/* Close button */}
              <button
                onClick={() => setSelectedImageModal(null)}
                className="absolute -top-12 right-0 text-white hover:text-gray-300 text-xl font-bold w-10 h-10 flex items-center justify-center rounded-full hover:bg-white hover:bg-opacity-20 transition-all z-10"
              >
                ×
              </button>

              {/* Image */}
              <div className="aspect-[9/16] bg-black rounded-lg overflow-hidden shadow-2xl">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={selectedImageModal.dataUrl}
                  alt={`Screenshot ${selectedImageModal.index + 1} - Full Size`}
                  className="w-full h-full object-cover"
                />
              </div>

              {/* Image info */}
              <div className="text-center mt-4">
                <p className="text-white text-sm">
                  Screenshot {selectedImageModal.index + 1}
                </p>
                <p className="text-gray-300 text-xs mt-1">
                  Press ESC or click outside to close
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Upload Area */}
        <div
          {...getRootProps()}
          className={`border-2 border-dashed rounded-lg p-12 text-center transition-colors cursor-pointer mb-8 ${
            isDragActive
              ? "border-blue-400 bg-blue-50"
              : "border-gray-300 hover:border-gray-400"
          }`}
        >
          <input {...getInputProps()} />
          <div className="space-y-4">
            <div className="text-6xl">📱</div>
            <div>
              {isDragActive ? (
                <p className="text-blue-600 text-lg">
                  Drop the screenshots here...
                </p>
              ) : (
                <div>
                  <p className="text-gray-600 text-lg mb-2">
                    Drag & drop social media screenshots here, or click to
                    select files
                  </p>
                  <p className="text-gray-500 text-sm">
                    Supports PNG, JPG, JPEG, GIF, BMP, WebP
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Date Selection */}
        <div className="bg-white rounded-lg shadow-lg p-6 mb-8">
          <div className="max-w-md">
            <label htmlFor="pdfDate" className="block text-sm font-medium text-gray-700 mb-2">
              📅 PDF Date
            </label>
            <input
              type="date"
              id="pdfDate"
              value={pdfDate}
              onChange={(e) => setPdfDate(e.target.value)}
              className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            />
            <p className="mt-2 text-sm text-gray-500">
              Leave empty to use today&apos;s date. This date will appear at the top of all PDF pages.
            </p>
          </div>
        </div>

        {/* Processing Status */}
        {isProcessing && (
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-6 mb-8">
            <div className="flex items-center">
              <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-blue-600 mr-3"></div>
              <div>
                <p className="font-semibold text-blue-900">Processing...</p>
                <p className="text-blue-700">{currentStep}</p>
              </div>
            </div>
          </div>
        )}

        {/* Action Buttons */}
        {images.length > 0 && (
          <div className="flex gap-4 mb-8 flex-wrap">
            <button
              onClick={
                !apiKey ? () => setIsSettingsModalOpen(true) : processImages
              }
              disabled={isProcessing}
              className={`px-6 py-3 rounded-lg font-semibold transition-colors ${
                isProcessing
                  ? "bg-gray-400 text-white cursor-not-allowed"
                  : !apiKey
                  ? "bg-orange-600 hover:bg-orange-700 text-white"
                  : "bg-blue-600 hover:bg-blue-700 text-white"
              }`}
            >
              {isProcessing
                ? "Processing..."
                : !apiKey
                ? "⚙️ Enter API Key First"
                : "Extract Follower Data"}
            </button>

            {images.some((img) => img.followerData.length > 0) && (
              <button
                onClick={() => generatePDF()}
                className="bg-green-600 hover:bg-green-700 text-white px-6 py-3 rounded-lg font-semibold transition-colors"
              >
                Generate PDF Report
              </button>
            )}

            <button
              onClick={startNewClipping}
              className="bg-blue-500 hover:bg-blue-600 text-white px-6 py-3 rounded-lg font-semibold transition-colors"
            >
              🆕 New Clipping
            </button>
          </div>
        )}

        {/* Account Information Section */}
        {images.length > 0 && images[0].followerData.length > 0 && (
          <div className="mb-8">
            <div className="bg-white rounded-lg shadow-lg p-6">
              <h2 className="text-2xl font-bold text-gray-900 mb-6">
                Account Information
              </h2>
              {images[0].followerData.map((follower, index) => (
                <div
                  key={index}
                  className="border-b last:border-b-0 pb-6 last:pb-0 mb-6 last:mb-0"
                >
                  {/* Account Header */}
                  <div className="flex items-center gap-3 mb-4">
                    <h3 className="text-xl font-semibold text-gray-900">
                      {images[0]?.platform === 'facebook_post' 
                        ? (follower.accountName || follower.name)
                        : `@${follower.accountName || follower.name}`}
                    </h3>
                    <div className="flex items-center gap-2">
                      {follower.isVerified && (
                        <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-blue-100 text-blue-800">
                          <span className="text-blue-600 mr-1">✓</span>
                          Verified
                        </span>
                      )}
                      {follower.isPrivate && (
                        <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-gray-100 text-gray-800">
                          <span className="text-gray-600 mr-1">🔒</span>
                          Private
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Account Stats Grid */}
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
                    {/* Followers */}
                    <div className="bg-gradient-to-br from-blue-50 to-blue-100 rounded-lg p-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-sm font-medium text-blue-600 mb-1">
                            Followers
                          </p>
                          <p className="text-2xl font-bold text-blue-900">
                            {follower.exactCount
                              ? follower.exactCount.toLocaleString()
                              : "N/A"}
                          </p>
                          {follower.uiDisplay && (
                            <p className="text-xs text-blue-700 mt-1">
                              UI Display: {follower.uiDisplay}
                            </p>
                          )}
                        </div>
                        <div className="text-blue-400 text-2xl">👥</div>
                      </div>
                    </div>

                    {/* Following */}
                    <div className="bg-gradient-to-br from-green-50 to-green-100 rounded-lg p-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-sm font-medium text-green-600 mb-1">
                            Following
                          </p>
                          <p className="text-2xl font-bold text-green-900">
                            {follower.followingCount !== null &&
                            follower.followingCount !== undefined
                              ? follower.followingCount.toLocaleString()
                              : "N/A"}
                          </p>
                        </div>
                        <div className="text-green-400 text-2xl">➕</div>
                      </div>
                    </div>

                    {/* Posts */}
                    <div className="bg-gradient-to-br from-purple-50 to-purple-100 rounded-lg p-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-sm font-medium text-purple-600 mb-1">
                            Posts
                          </p>
                          <p className="text-2xl font-bold text-purple-900">
                            {follower.postsCount !== null &&
                            follower.postsCount !== undefined
                              ? follower.postsCount.toLocaleString()
                              : "N/A"}
                          </p>
                        </div>
                        <div className="text-purple-400 text-2xl">📸</div>
                      </div>
                    </div>

                    {/* Account Status */}
                    <div className="bg-gradient-to-br from-gray-50 to-gray-100 rounded-lg p-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-sm font-medium text-gray-600 mb-1">
                            Status
                          </p>
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <div
                                className={`w-2 h-2 rounded-full ${
                                  follower.isVerified
                                    ? "bg-blue-500"
                                    : "bg-gray-300"
                                }`}
                              ></div>
                              <span className="text-xs text-gray-700">
                                {follower.isVerified
                                  ? "Verified"
                                  : "Not Verified"}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <div
                                className={`w-2 h-2 rounded-full ${
                                  follower.isPrivate
                                    ? "bg-red-500"
                                    : "bg-green-500"
                                }`}
                              ></div>
                              <span className="text-xs text-gray-700">
                                {follower.isPrivate ? "Private" : "Public"}
                              </span>
                            </div>
                          </div>
                        </div>
                        <div className="text-gray-400 text-2xl">ℹ️</div>
                      </div>
                    </div>
                  </div>

                  {/* Engagement Metrics */}
                  {follower.exactCount &&
                    follower.followingCount !== null &&
                    follower.followingCount !== undefined && (
                      <div className="bg-gray-50 rounded-lg p-4">
                        <h4 className="text-sm font-semibold text-gray-800 mb-3">
                          Engagement Insights
                        </h4>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div>
                            <p className="text-xs text-gray-600 mb-1">
                              Following Ratio
                            </p>
                            <p className="text-sm font-medium">
                              {follower.followingCount > 0
                                ? `${(
                                    follower.exactCount /
                                    follower.followingCount
                                  ).toFixed(2)}:1`
                                : "N/A"}
                            </p>
                            <p className="text-xs text-gray-500">
                              (Followers per Following)
                            </p>
                          </div>
                          {follower.postsCount !== null &&
                            follower.postsCount !== undefined &&
                            follower.postsCount > 0 && (
                              <div>
                                <p className="text-xs text-gray-600 mb-1">
                                  Avg Followers per Post
                                </p>
                                <p className="text-sm font-medium">
                                  {Math.round(
                                    follower.exactCount / follower.postsCount
                                  ).toLocaleString()}
                                </p>
                                <p className="text-xs text-gray-500">
                                  (Total followers ÷ Posts)
                                </p>
                              </div>
                            )}
                        </div>
                      </div>
                    )}

                  {/* Error State */}
                  {follower.error && (
                    <div className="bg-red-50 border border-red-200 rounded-lg p-4 mt-4">
                      <div className="flex items-center">
                        <div className="text-red-400 mr-3">⚠️</div>
                        <div>
                          <p className="text-red-800 font-medium">
                            Data Fetch Error
                          </p>
                          <p className="text-red-600 text-sm">
                            {follower.error}
                          </p>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Images Preview */}
        {images.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {images.map((image, index) => (
              <div
                key={index}
                className="bg-white rounded-lg shadow-lg overflow-hidden"
              >
                <div
                  className="aspect-[9/16] bg-gray-100 cursor-pointer hover:bg-gray-50 transition-colors group relative overflow-hidden flex items-center justify-center"
                  onClick={() =>
                    setSelectedImageModal({ dataUrl: image.dataUrl, index })
                  }
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={image.dataUrl}
                    alt={`Screenshot ${index + 1}`}
                    className="max-w-full max-h-full object-contain"
                    onError={(e) => {
                      console.error("Image failed to load:", e);
                    }}
                  />
                  {/* Hover overlay */}
                  <div className="absolute inset-0 bg-black/0  group-hover:bg-black/20 transition-all duration-200 flex items-center justify-center">
                    <div className="text-white opacity-0 group-hover:opacity-100 transition-opacity duration-200 bg-black bg-opacity-50 px-3 py-1 rounded-full text-sm">
                      Click to view full size
                    </div>
                  </div>
                </div>

                <div className="p-4">
                  <h3 className="font-semibold text-gray-900 mb-3">
                    Screenshot {index + 1}
                  </h3>

                  {index === 0 ? (
                    // First image - show processing status
                    <div className="space-y-2">
                      {image.extractedNames.length > 0 ? (
                        <div className="text-sm text-green-600">
                          ✓ Analyzed ({image.extractedNames.length} names found)
                        </div>
                      ) : (
                        <div className="text-sm text-gray-500">
                          Ready for analysis
                        </div>
                      )}
                      {image.followerData.length > 0 && (
                        <div className="text-sm text-blue-600">
                          ✓ Account data retrieved
                        </div>
                      )}
                    </div>
                  ) : (
                    // Subsequent images - show as screenshot only
                    <div className="text-sm text-gray-500">
                      Screenshot only (analysis uses first image)
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Instructions */}
        <div className="mt-12 bg-white rounded-lg shadow-lg p-6">
          <h2 className="text-2xl font-bold text-gray-900 mb-4">How to Use</h2>
          <div className="space-y-4 text-gray-600">
            <div className="flex items-start">
              <span className="flex-shrink-0 w-8 h-8 bg-blue-100 text-blue-600 rounded-full flex items-center justify-center text-sm font-semibold mr-3">
                1
              </span>
              <p>
                Upload screenshots from Instagram stories that show follower
                names
              </p>
            </div>
            <div className="flex items-start">
              <span className="flex-shrink-0 w-8 h-8 bg-blue-100 text-blue-600 rounded-full flex items-center justify-center text-sm font-semibold mr-3">
                2
              </span>
              <p>
                Enter your OpenAI API key and click &quot;Extract Follower
                Data&quot; to analyze images with AI
              </p>
            </div>
            <div className="flex items-start">
              <span className="flex-shrink-0 w-8 h-8 bg-blue-100 text-blue-600 rounded-full flex items-center justify-center text-sm font-semibold mr-3">
                3
              </span>
              <p>
                Review the extracted follower names and their follower counts
              </p>
            </div>
            <div className="flex items-start">
              <span className="flex-shrink-0 w-8 h-8 bg-blue-100 text-blue-600 rounded-full flex items-center justify-center text-sm font-semibold mr-3">
                4
              </span>
              <p>Generate a PDF report with all the data for your records</p>
            </div>
          </div>

          <div className="mt-6 p-4 bg-yellow-50 rounded-lg border border-yellow-200">
            <p className="text-yellow-800 text-sm">
              <strong>Note:</strong> This tool uses OpenAI&apos;s vision API to
              analyze images and extract account names. With a BrightData API
              key, real Instagram follower counts are retrieved. Otherwise,
              simulated data is used. All API keys are used client-side and not
              stored.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
