export type MediaExecutableName = "ffprobe" | "ffmpeg";

export type ExecutableResolution =
  | { readonly status: "found"; readonly path: string; readonly source: "process-path" | "homebrew-default" }
  | { readonly status: "missing"; readonly name: MediaExecutableName };

export interface ExecutableResolver {
  resolve(name: MediaExecutableName): ExecutableResolution;
}

export interface ResolvedMediaExecutables {
  readonly ffprobe?: Extract<ExecutableResolution, { status: "found" }>;
  readonly ffmpeg: Extract<ExecutableResolution, { status: "found" }>;
}
