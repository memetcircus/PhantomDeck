# S3: Direct-path screen capture

Date: 2026-11-11  
Spec task: phantomdeck-core 18.2 (manual spike)  
Requirements: 19.1, 19.2, 19.3

## Command

The owner tested macOS interactive region capture with a private output path:

```console
screencapture -i <private path>
```

## Observations

- The first use requested macOS Screen Recording permission.
- After the permission was allowed, the command successfully wrote `capture.png` to the requested private output path.
- Pressing Escape returned exit code `0` and left the output directory empty.
- The owner did not report the behavior of the macOS floating screenshot thumbnail. That behavior remains untested.

## Conclusion

Direct-path capture works. A successful interactive capture writes the image to the requested private path, and Escape can be identified by the absence of an output file even though the command returns exit code `0`.

The floating-thumbnail behavior remains an open question. It must be checked before the screenshot implementation treats the direct-path flow as fully verified.
