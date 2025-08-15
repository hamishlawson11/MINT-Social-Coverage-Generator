# Platform Detection for Social Media Screenshots

This enhancement adds support for detecting and processing different types of social media screenshots:

## Supported Platforms

### 1. Instagram Stories (Mobile)
- **Format**: Vertical mobile screenshots
- **Cropping**: ✅ Required (crops top and bottom)
- **Username Location**: Top of screen
- **UI Indicators**: Story interface, mobile format

### 2. Instagram Posts (Desktop/Web)
- **Format**: Horizontal layout with comments section
- **Cropping**: ❌ Not needed (uses full screenshot)
- **Username Location**: Top-left next to profile picture
- **UI Indicators**: Blue "Follow" button, comments on right side

### 3. TikTok (Mobile/Desktop)
- **Format**: Vertical format with video content
- **Cropping**: ❌ Not needed (uses full screenshot)
- **Username Location**: Bold text to left of red "Follow" button
- **UI Indicators**: Red "Follow" button, video content

## Key Features

### Platform Detection
- **AI-Powered**: Uses GPT-4 Vision to analyze screenshots
- **Visual Indicators**: Detects platform-specific UI elements
- **Confidence Scoring**: Returns confidence level for detection
- **Fallback Logic**: Keyword-based detection if AI fails

### Smart Processing
- **Conditional Cropping**: Only crops Instagram stories
- **Platform-Specific Extraction**: Different logic for each platform
- **Username Detection**: Extracts main username from appropriate location
- **Mention Extraction**: Finds additional usernames in comments/captions

## Usage

### Basic Usage
```typescript
import { extractAccountNamesFromImage } from './platformDetection';

const result = await extractAccountNamesFromImage(
  imageDataUrl,
  openaiInstance,
  165, // cropTop
  280  // cropBottom
);

console.log(result.usernames);        // All usernames found
console.log(result.detectedUsername); // Main username
```

### Platform Detection Only
```typescript
import { detectPlatform } from './platformDetection';

const detection = await detectPlatform(imageDataUrl, openaiInstance);
console.log(detection.platform);    // 'instagram_story' | 'instagram_post' | 'tiktok'
console.log(detection.confidence);  // 0.0 - 1.0
console.log(detection.username);    // Main username if detected
```

### Image Processing
```typescript
import { processImageByPlatform } from './platformDetection';

const processedImage = await processImageByPlatform(
  imageDataUrl,
  'instagram_story', // platform
  165,               // cropTop
  280                // cropBottom
);
```

## Implementation Details

### Platform Detection Logic
1. **Instagram Stories**: Mobile vertical format, story interface
2. **Instagram Posts**: Horizontal layout, blue "Follow" button
3. **TikTok**: Vertical format, red "Follow" button, video content

### Username Extraction by Platform
1. **Instagram Stories**: 
   - Story poster from top section
   - Followers from cropped middle section
2. **Instagram Posts**:
   - Main poster from top-left
   - Mentions from comments/captions
3. **TikTok**:
   - Creator from left of red "Follow" button
   - Mentions from comments/captions

### Error Handling
- Graceful fallback to Instagram story format
- Detailed error logging
- Returns empty arrays on failure

## Integration with Existing Code

### Update ProcessedImage Interface
```typescript
interface ProcessedImage {
  file: File;
  dataUrl: string;
  originalDataUrl?: string;
  extractedNames: string[];
  followerData: FollowerData[];
  platform?: ScreenshotPlatform;        // NEW
  detectedUsername?: string;            // NEW
}
```

### Update Analysis Function
```typescript
// Old
const usernames = await extractAccountNamesFromImage(imageDataUrl);

// New
const result = await extractAccountNamesFromImage(imageDataUrl, openai, cropTop, cropBottom);
const usernames = result.usernames;
const mainUsername = result.detectedUsername;
```

## Benefits

1. **Multi-Platform Support**: Handle Instagram stories, posts, and TikTok
2. **Smart Cropping**: Only crop when necessary
3. **Accurate Username Extraction**: Platform-specific logic
4. **Future-Proof**: Easy to add new platforms
5. **Backward Compatible**: Existing Instagram story functionality preserved

## Testing

Test with different screenshot types:
- Instagram story screenshots (should crop)
- Instagram post screenshots (should not crop)
- TikTok screenshots (should not crop)

Verify username extraction accuracy for each platform type. 