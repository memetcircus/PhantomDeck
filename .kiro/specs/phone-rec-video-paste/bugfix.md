# Bugfix Requirements Document

## Introduction

Phone Rec accepts a video from the iPhone Shortcut, but the extracted video frames do not reach the Kiro chat even though the Shortcut reports that the media was sent. The macOS startup notification also shows obsolete diagnostic host, LAN, and upload-URL details instead of the agreed user instruction. This bugfix covers the video handoff and startup notification while preserving the existing secure receiver and media-flow safeguards.

## Bug Analysis

### Current Behavior (Defect)

1.1 WHEN Phone Rec accepts a video upload from the iPhone Shortcut and the Shortcut reports that the media was sent THEN the system does not make the extracted video frames appear in Kiro chat.

1.2 WHEN Phone Rec starts waiting for an upload THEN the macOS startup notification displays the obsolete Host, LAN IPv4, and Upload URL diagnostic message instead of the agreed English instruction.

### Expected Behavior (Correct)

2.1 WHEN Phone Rec accepts a video upload and `ffprobe` and `ffmpeg` are available through the configured or executable-fallback resolution THEN the system SHALL successfully probe and extract the video frames, select the permitted frames, and paste each selected frame into Kiro chat as a file reference so that the frames appear in the chat.

2.2 WHEN Phone Rec starts waiting for an upload THEN the system SHALL show a macOS notification whose message is exactly: “Open Shortcuts and run ‘PhantomDeck Record’. Record a short clip, then stop recording. To set up the Shortcut, hold Phone Rec for 1 second to show the QR code.”

2.3 WHEN an accepted video cannot be extracted or its selected frames cannot be pasted into Kiro chat THEN the system SHALL report the Phone Rec action as unsuccessful through the existing error or alert path rather than presenting the action as a successful frame handoff.

### Unchanged Behavior (Regression Prevention)

3.1 WHEN Phone Rec receives an upload THEN the system SHALL CONTINUE TO require the persistent receiver token in the upload URL and reject requests that do not use the exact tokenized upload path.

3.2 WHEN the owner holds Phone Rec for the setup gesture THEN the system SHALL CONTINUE TO generate and present a QR code for the complete tokenized upload URL, without starting a capture flow, and SHALL continue to clean up the QR artifact after its existing retention period.

3.3 WHEN Phone Rec pastes a photo or extracted video frame THEN the system SHALL CONTINUE TO save the user's clipboard before the paste flow and restore it afterwards, including when the flow fails.

3.4 WHEN Phone Rec finishes processing an uploaded photo or video, whether processing succeeds or fails THEN the system SHALL CONTINUE TO remove the uploaded file and all extracted temporary frame files.

3.5 WHEN Phone Rec processes a video THEN the system SHALL CONTINUE TO extract at 1 frame per second, scale frames to a width of 1280 pixels, rotate portrait video to landscape, select no more than eight frames evenly spread across the ordered extraction result including the first and last frame when more than one frame is selected, and paste the selected frames as file references.

3.6 WHEN Phone Rec receives a supported photo upload THEN the system SHALL CONTINUE TO paste the photo as a file reference without extracting video frames.

3.7 WHEN the receiver is started for Phone Rec THEN the system SHALL CONTINUE TO listen only for the current capture, accept only the existing supported POST upload forms, close after the first valid upload or its existing timeout, and leave unrelated receiver and clipboard behavior unchanged.
