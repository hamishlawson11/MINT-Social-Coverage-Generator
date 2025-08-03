"use client";

import { useState, useCallback } from "react";
import { useDropzone } from "react-dropzone";
import jsPDF from "jspdf";
import OpenAI from "openai";
// Removed ScrapFly SDK - using direct API calls instead

interface FollowerData {
  name: string;
  exactCount: number | null;
  uiDisplay: string | null;
  error?: string;
}

interface ProcessedImage {
  file: File;
  dataUrl: string;
  originalDataUrl?: string; // Store original high-res image
  extractedNames: string[];
  followerData: FollowerData[];
}

export default function Home() {
  const [images, setImages] = useState<ProcessedImage[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [currentStep, setCurrentStep] = useState<string>("");
  const [apiKey, setApiKey] = useState<string>("");
  const [scrapflyKey, setScrapflyKey] = useState<string>("");
  const [cropTop, setCropTop] = useState<number>(165);
  const [cropBottom, setCropBottom] = useState<number>(280);
  const [pdfDate, setPdfDate] = useState<string>("");

  const cropImageOnUpload = useCallback(
    (imageDataUrl: string): Promise<string> => {
      return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement("canvas");
          const ctx = canvas.getContext("2d")!;

          // Calculate cropped dimensions using state values
          const croppedHeight = img.height - cropTop - cropBottom;

          // Ensure we have a valid crop area
          if (croppedHeight <= 0) {
            // If image is too small, just return the original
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
            croppedHeight, // source rectangle (skip top 160px, bottom 280px)
            0,
            0,
            img.width,
            croppedHeight // destination rectangle
          );

          resolve(canvas.toDataURL("image/png", 1.0)); // Use PNG with maximum quality
        };
        img.src = imageDataUrl;
      });
    },
    [cropTop, cropBottom]
  );

  const onDrop = useCallback(
    (acceptedFiles: File[]) => {
      const imageFiles = acceptedFiles.filter((file) =>
        file.type.startsWith("image/")
      );

      imageFiles.forEach((file) => {
        const reader = new FileReader();
        reader.onload = async () => {
          const originalDataUrl = reader.result as string;
          // Crop the image immediately on upload with higher quality
          const croppedDataUrl = await cropImageOnUpload(originalDataUrl);
          setImages((prev) => [
            ...prev,
            {
              file,
              dataUrl: croppedDataUrl,
              originalDataUrl, // Store original for high-res PDF generation
              extractedNames: [],
              followerData: [],
            },
          ]);
        };
        reader.readAsDataURL(file);
      });
    },
    [cropImageOnUpload]
  );

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: {
      "image/*": [".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp"],
    },
    multiple: true,
  });

  const cropImageTop = (imageDataUrl: string): Promise<string> => {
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

        resolve(canvas.toDataURL("image/png", 1.0)); // Use PNG with maximum quality
      };
      img.src = imageDataUrl;
    });
  };

  const extractAccountNamesFromImage = async (
    imageDataUrl: string
  ): Promise<string[]> => {
    try {
      if (!apiKey) {
        throw new Error("OpenAI API key is required");
      }

      const openai = new OpenAI({
        apiKey: apiKey,
        dangerouslyAllowBrowser: true,
      });

      setCurrentStep("Analyzing image with AI...");

      // Create a top-cropped version for story poster detection
      const topCroppedImage = await cropImageTop(imageDataUrl);

      // First, analyze the top section for story poster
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

      // Then analyze the full cropped image for follower names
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
                  url: imageDataUrl,
                },
              },
            ],
          },
        ],
        max_tokens: 300,
      });

      // Helper function to parse AI response
      const parseAIResponse = (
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

      // Parse both responses
      const topContent = topResponse.choices[0]?.message?.content?.trim() || "";
      const fullContent =
        fullResponse.choices[0]?.message?.content?.trim() || "";

      const storyPoster = parseAIResponse(topContent, "Story Poster");
      const followers = parseAIResponse(fullContent, "Followers");

      // Combine and deduplicate
      const allUsernames = [...new Set([...storyPoster, ...followers])];
      console.log("All extracted usernames:", allUsernames);

      return allUsernames;
    } catch (error) {
      console.error("AI Image Analysis Error:", error);
      setCurrentStep("Error analyzing image");
      return [];
    }
  };

  const lookupFollowerCount = async (
    username: string
  ): Promise<{
    exactCount: number | null;
    uiDisplay: string | null;
  } | null> => {
    try {
      const response = await fetch("/api/followers", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          username,
          scrapflyKey,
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
        return { exactCount: data.followerCount, uiDisplay: null };
      } else {
        console.log(`Real data for @${username}:`);
        console.log(`  Exact count: ${data.exactCount}`);
        console.log(`  UI display: ${data.uiDisplay}`);
        return { exactCount: data.exactCount, uiDisplay: data.uiDisplay };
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
      for (let i = 0; i < images.length; i++) {
        setCurrentStep(`Processing image ${i + 1} of ${images.length}...`);

        // Extract account names from image using AI
        const extractedNames = await extractAccountNamesFromImage(
          images[i].dataUrl
        );

        // Look up follower counts
        setCurrentStep(`Looking up follower data for image ${i + 1}...`);
        const followerData: FollowerData[] = [];

        // Only lookup follower data for the first image
        if (i === 0) {
          for (const name of extractedNames) {
            setCurrentStep(`Looking up @${name}...`);
            const followerInfo = await lookupFollowerCount(name);
            if (followerInfo) {
              followerData.push({
                name,
                exactCount: followerInfo.exactCount,
                uiDisplay: followerInfo.uiDisplay,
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
        } else {
          // For subsequent images, just note that they're processed but don't lookup data
          setCurrentStep(
            `Processed image ${i + 1} - using data from first image`
          );
        }

        // Update the image data
        setImages((prev) =>
          prev.map((img, index) =>
            index === i ? { ...img, extractedNames, followerData } : img
          )
        );
      }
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

    let isFirstPage = true;

    // Process all images in chunks of 4
    for (let chunkStart = 0; chunkStart < images.length; chunkStart += 4) {
      if (!isFirstPage) {
        pdf.addPage();
      }
      isFirstPage = false;

      const imageChunk = images.slice(chunkStart, chunkStart + 4);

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
      const usernameText = `@${userName}`;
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

      // Add clickable link
      const instagramUrl = `https://www.instagram.com/${userName}/`;
      pdf.link(usernameStartX, 57 - 8, usernameWidth, 10, {
        url: instagramUrl,
      });

      // Reset text color
      pdf.setTextColor(0, 0, 0);

      // Followers (tight spacing)
      pdf.setFontSize(10);
      pdf.text(`Followers: ${followerCount}`, pageWidth / 2, 64, {
        align: "center",
      });

      // Calculate grid layout for images
      const startY = 85;
      const margin = 20;
      const availableHeight = pageHeight - startY - margin;
      const availableWidth = pageWidth - margin * 2;

      let cols = Math.min(2, imageChunk.length);
      let rows = Math.ceil(imageChunk.length / cols);

      // Special case for 3 images: 2 on top, 1 centered below
      if (imageChunk.length === 3) {
        cols = 2;
        rows = 2;
      }

      const imageWidth = availableWidth / cols - 10;
      const imageHeight = availableHeight / rows - 10;

      // Place images
      for (let i = 0; i < imageChunk.length; i++) {
        const image = imageChunk[i];
        const row = Math.floor(i / cols);
        const col = i % cols;

        let x = margin + col * (imageWidth + 10);
        const y = startY + row * (imageHeight + 10);

        // Special positioning for 3 images (center the third image)
        if (imageChunk.length === 3 && i === 2) {
          x = (pageWidth - imageWidth) / 2;
        }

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

                // Create high-resolution cropped canvas
                const canvas = document.createElement("canvas");
                const ctx = canvas.getContext("2d")!;

                // Crop settings (using state values)
                const croppedHeight = img.height - cropTop - cropBottom;

                // If image is too small to crop, use full image
                if (croppedHeight <= 0) {
                  // Use full image if can't crop
                  const aspectRatio = img.width / img.height;
                  let finalWidth = imageWidth;
                  let finalHeight = imageHeight;

                  if (aspectRatio > imageWidth / imageHeight) {
                    finalHeight = finalWidth / aspectRatio;
                  } else {
                    finalWidth = finalHeight * aspectRatio;
                  }

                  const centerX = x + (imageWidth - finalWidth) / 2;
                  const centerY = y + (imageHeight - finalHeight) / 2;

                  // High-resolution rendering
                  const scale = 3;
                  canvas.width = finalWidth * scale;
                  canvas.height = finalHeight * scale;
                  ctx.scale(scale, scale);
                  ctx.imageSmoothingEnabled = true;
                  ctx.imageSmoothingQuality = "high";
                  ctx.drawImage(img, 0, 0, finalWidth, finalHeight);

                  const imageData = canvas.toDataURL("image/png", 1.0);
                  pdf.addImage(
                    imageData,
                    "PNG",
                    centerX,
                    centerY,
                    finalWidth,
                    finalHeight
                  );
                } else {
                  // Crop the image at full resolution
                  const croppedAspectRatio = img.width / croppedHeight;
                  let finalWidth = imageWidth;
                  let finalHeight = imageHeight;

                  if (croppedAspectRatio > imageWidth / imageHeight) {
                    finalHeight = finalWidth / croppedAspectRatio;
                  } else {
                    finalWidth = finalHeight * croppedAspectRatio;
                  }

                  const centerX = x + (imageWidth - finalWidth) / 2;
                  const centerY = y + (imageHeight - finalHeight) / 2;

                  // High-resolution rendering with crop
                  const scale = 10;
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

                  const imageData = canvas.toDataURL("image/png", 1.0);
                  pdf.addImage(
                    imageData,
                    "PNG",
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
          pdf.setDrawColor(200, 200, 200);
          pdf.setFillColor(240, 240, 240);
          pdf.rect(x, y, imageWidth, imageHeight, "F");
          pdf.setFontSize(10);
          pdf.setTextColor(100, 100, 100);
          pdf.text("Image Error", x + imageWidth / 2, y + imageHeight / 2, {
            align: "center",
          });
          pdf.setTextColor(0, 0, 0); // Reset text color
        }
      }
    }

    pdf.save("mint-follower-report.pdf");
  };

  const resetAll = () => {
    setImages([]);
    setIsProcessing(false);
    setCurrentStep("");
    setPdfDate("");
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-purple-50 to-blue-50 p-8">
      <div className="max-w-6xl mx-auto">
        <div className="text-center mb-8">
          <h1 className="text-4xl font-bold text-gray-900 mb-4">
            Instagram Follower Report
          </h1>
          <p className="text-gray-600 text-lg">
            Upload Instagram story screenshots to extract follower names and
            generate reports
          </p>
        </div>

        {/* API Key Input */}
        <div className="mb-8">
          <div className="bg-white rounded-lg shadow-lg p-6">
            <h2 className="text-xl font-semibold text-gray-900 mb-4">
              OpenAI API Configuration
            </h2>
            <div className="space-y-4">
              <div>
                <label
                  htmlFor="apiKey"
                  className="block text-sm font-medium text-gray-700 mb-2"
                >
                  OpenAI API Key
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
                  Enter your OpenAI API key to use AI image analysis. Get one at{" "}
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
                  htmlFor="scrapflyKey"
                  className="block text-sm font-medium text-gray-700 mb-2"
                >
                  ScrapFly API Key (Optional)
                </label>
                <input
                  type="password"
                  id="scrapflyKey"
                  value={scrapflyKey}
                  onChange={(e) => setScrapflyKey(e.target.value)}
                  placeholder="scp-..."
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
                <p className="mt-2 text-sm text-gray-500">
                  Enter your ScrapFly API key for real Instagram follower
                  counts. Get one at{" "}
                  <a
                    href="https://scrapfly.io"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-600 hover:underline"
                  >
                    scrapfly.io
                  </a>{" "}
                  (without this, mock follower data will be used)
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Crop Settings */}
        <div className="mb-8">
          <div className="bg-white rounded-lg shadow-lg p-6">
            <h2 className="text-xl font-semibold text-gray-900 mb-4">
              Image Crop Settings
            </h2>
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
                <strong>Tip:</strong> Adjust these values to fine-tune which
                part of your Instagram screenshots are analyzed and included in
                the PDF. Higher values crop more content.
              </p>
            </div>
          </div>
        </div>

        {/* PDF Date Setting */}
        <div className="mb-8">
          <div className="bg-white rounded-lg shadow-lg p-6">
            <h2 className="text-xl font-semibold text-gray-900 mb-4">
              PDF Report Date
            </h2>
            <div>
              <label
                htmlFor="pdfDate"
                className="block text-sm font-medium text-gray-700 mb-2"
              >
                Report Date (optional)
              </label>
              <input
                type="date"
                id="pdfDate"
                value={pdfDate}
                onChange={(e) => setPdfDate(e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              />
              <p className="mt-2 text-sm text-gray-500">
                Leave empty to use today&apos;s date. This date will appear at
                the top of all PDF pages.
              </p>
            </div>
          </div>
        </div>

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
                    Drag & drop Instagram story screenshots here, or click to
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
              onClick={processImages}
              disabled={isProcessing || !apiKey}
              className="bg-blue-600 hover:bg-blue-700 disabled:bg-gray-400 text-white px-6 py-3 rounded-lg font-semibold transition-colors"
            >
              {isProcessing
                ? "Processing..."
                : !apiKey
                ? "Enter API Key First"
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
              onClick={resetAll}
              className="bg-gray-500 hover:bg-gray-600 text-white px-6 py-3 rounded-lg font-semibold transition-colors"
            >
              Reset All
            </button>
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
                <div className="aspect-video bg-gray-100 flex items-center justify-center">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={image.dataUrl}
                    alt={`Screenshot ${index + 1}`}
                    className="max-w-full max-h-full object-contain"
                  />
                </div>

                <div className="p-4">
                  <h3 className="font-semibold text-gray-900 mb-3">
                    Screenshot {index + 1}
                  </h3>

                  {image.extractedNames.length > 0 && (
                    <div className="mb-3">
                      <p className="text-sm text-gray-600 mb-2">
                        Extracted names: {image.extractedNames.length}
                      </p>
                    </div>
                  )}

                  {image.followerData.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-sm font-medium text-gray-700">
                        Follower Data:
                      </p>
                      <div className="max-h-32 overflow-y-auto">
                        {image.followerData.map((follower, fIndex) => (
                          <div
                            key={fIndex}
                            className="text-xs text-gray-600 flex justify-between"
                          >
                            <span>@{follower.name}</span>
                            <div className="text-right">
                              {follower.exactCount ? (
                                <>
                                  <div className="font-medium">
                                    {follower.exactCount.toLocaleString()}
                                  </div>
                                  {follower.uiDisplay && (
                                    <div className="text-xs text-gray-500">
                                      UI: {follower.uiDisplay}
                                    </div>
                                  )}
                                </>
                              ) : (
                                <div>N/A</div>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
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
              analyze images and extract account names. With a ScrapFly API key,
              real Instagram follower counts are retrieved. Otherwise, simulated
              data is used. All API keys are used client-side and not stored.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
