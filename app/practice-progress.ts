import { studioStorage } from './studio-storage';

export const practiceKey = (account: string) => 'studio:practice:v1:' + account;
export const lessonKey = (account: string) => practiceKey(account) + ':lesson';

export const lessons = [
  [
    'title',
    'Rename the headline',
    'Double-click “reGELerate” on Home. Type your own title, then click outside the text.',
  ],
  [
    'style',
    'Style your text',
    'Click a line of text. Try Italic in the floating toolbar, or change the font, size or color.',
  ],
  [
    'move',
    'Move an object',
    'Drag a text block a little to the right, or select it and press an arrow key. Resizing it works too.',
  ],
  [
    'insert',
    'Add an element',
    'Open Insert element and choose Text. You can also drag any element onto the page.',
  ],
  [
    'note',
    'Leave a comment',
    'Choose Annotate, then click a spot on your site. Your practice comment is private.',
  ],
  [
    'preview',
    'Preview your edits',
    'Select Preview at the top to try the website without the editing tools.',
  ],
  [
    'phone',
    'Check the phone layout',
    'In Preview, open the screen size menu and select Phone.',
  ],
] as const;
export const courses = {
  basics: { title: 'Editor basics', steps: lessons },
  pages: {
    title: 'Pages & navigation',
    steps: [
      [
        'create',
        'Create a new page',
        'Open Pages → New page. Enter a title like “Our mission”, choose a header menu group and select Create page.',
      ],
      [
        'rename',
        'Rename a menu group',
        'Open Pages. Double-click a group name such as Project, give it a new name and press Enter.',
      ],
      [
        'navigate',
        'Try your menu',
        'Choose Preview and use the header menu or page picker to move from your new page to another page.',
      ],
    ],
  },
  media: {
    title: 'Media library',
    steps: [
      [
        'describe',
        'Describe an image',
        'Open Media, choose a sample image and add Alt text for someone who cannot see it. Select Save details.',
      ],
      [
        'place',
        'Insert your image',
        'In Media, choose the image you described and select Insert on page. You can also drag it onto the canvas.',
      ],
      [
        'imageSize',
        'Resize the image',
        'Select the image you inserted. Drag a corner handle to resize its frame.',
      ],
    ],
  },
  animation: {
    title: 'Create an animation',
    steps: [
      [
        'effect',
        'Animate a text block',
        'Click the large headline. In Properties, expand Animation timeline and choose Rise or another starting effect.',
      ],
      [
        'trigger',
        'Set the trigger',
        'Under Start animation, choose Page load on the same object.',
      ],
      [
        'timing',
        'Adjust the timing',
        'Change Duration to a different number of seconds, then click away from the field.',
      ],
      [
        'play',
        'Watch your animation',
        'Choose Preview to see the animation play when the page loads.',
      ],
    ],
  },
  mcp: {
    title: 'Connect AI through MCP',
    steps: [
      [
        'annotate',
        'Find the connection settings',
        'Select Annotate. This exercise uses a simulated AI client and creates no real connection.',
      ],
      [
        'link',
        'Create a practice link',
        'Open Connect AI via MCP. Choose Read only, enter a name and create your practice link.',
      ],
      [
        'connect',
        'Test the connection',
        'In Connect AI via MCP, paste the practice URL into the sample client and test it. Keep real URLs private.',
      ],
    ],
  },
  publish: {
    title: 'Publish to iGEM',
    steps: [
      [
        'inspect',
        'Check the site first',
        'Open Preview and switch the screen size to Phone. This rehearsal runs locally without sending your site to iGEM.',
      ],
      [
        'destination',
        'Check the destination',
        'Open Publish wiki, enter the example wiki URL and Team ID, then check the detected year and team.',
      ],
      [
        'review',
        'Practice requesting a review',
        'In Publish wiki, select Create a merge request only, then run the simulation.',
      ],
    ],
  },
} as const;
export type Course = keyof typeof courses;
export const advancedCourses = (Object.keys(courses) as Course[]).filter(
  (c) => c !== 'basics',
);
export const courseFor = (params: URLSearchParams): Course => {
  const name = params.get('lesson');
  return name && Object.hasOwn(courses, name) ? (name as Course) : 'basics';
};
export const practiceAccount = (account: string, course: Course) =>
  course === 'basics' ? account : JSON.stringify([account, course]);
export type Lesson = (typeof courses)[Course]['steps'][number][0];

type Progress = { done: Lesson[]; skipped: Lesson[] };
export function readProgress(key: string): Progress {
  try {
    const saved = JSON.parse(studioStorage.getItem(key) || 'null');
    if (Array.isArray(saved?.done) && Array.isArray(saved?.skipped))
      return saved;
  } catch {
    /* Start with a fresh checklist. */
  }
  return { done: [], skipped: [] };
}
