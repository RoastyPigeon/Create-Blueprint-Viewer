import type { Resources } from '../resources.ts';
export interface LessonHost {
  resources: Resources;
  iconUrls?: Map<string, string>;
  textureSources?: import('../scene/texture-sources.ts').TextureSources;
  course?: string;
  directChallenge?: boolean;
  replay(practice: boolean, step: number, course?: string): void;
  practice: boolean;
  practiceFrom?: string;
  step: number;
  readonly opening: boolean;
  directory(): void;
  completed?(): void;
  ready(): void;
  exit(): void;
  progress(step: number, practice: boolean): void;
}
// Only an in-memory frame owned by this viewer can enter the temporary workspace.
export const lessonHost =
  typeof window === 'undefined'
    ? undefined
    : (window.frameElement as (HTMLElement & { lesson?: LessonHost }) | null)?.lesson;
