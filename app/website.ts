import {
  newNode,
  emptyLayout,
  type CanvasNode,
  type CanvasLayout,
} from './canvas-schema';
export const SETTINGS = 'site:website';
export type PageOptions = {
  draft?: boolean;
  path?: string;
  redirects?: string[];
  title?: string;
  description?: string;
  header?: boolean;
  footer?: boolean;
  footerText?: string;
};
export type Entry = {
  slug: string;
  title: string;
  body: string;
  image?: string;
};
export type Collection = { page: string; name: string; entries: Entry[] };
export type Website = {
  language?: string;
  icon?: string;
  socialImage?: string;
  url?: string;
  analytics?: boolean;
  header?: boolean;
  footer?: boolean;
  footerText?: string;
  accent?: string;
  logo?: string;
  pages?: Record<string, PageOptions>;
  form?: {
    page: string;
    heading: string;
    button: string;
    thanks: string;
    endpoint?: string;
  };
  collections?: Collection[];
  navigation?: 'inline' | 'groups';
  footerLinks?: { label: string; href: string }[];
};
export function website(value?: string): Website {
  try {
    return JSON.parse(value || '{}') || {};
  } catch {
    return {};
  }
}
export const legacyDraft = (slug: string) =>
  /(?:^|-)(?:backup|test|scratch)(?:-|$)/i.test(slug);
export const sitePaths = ['business', 'portfolio', 'research'] as const;
export const patterns = [
  'Hero',
  'Services',
  'Gallery',
  'Testimonials',
  'FAQ',
  'Contact',
  'Two columns',
] as const;
export function sectionPattern(
  pattern: string,
  uid: () => string,
  name = 'Your studio',
  accent = '#4338ca',
) {
  const block = (title: string, body: string, span = 12): CanvasNode => ({
    ...newNode(uid(), 'text', title),
    body,
    span,
    tabletSpan: span === 4 ? 6 : span,
    mobileSpan: 12,
    padding: 24,
    radius: 14,
    background: '#f6f6fa',
    textColor: '#202234',
  });
  if (pattern === 'Hero')
    return [
      {
        ...block(name, 'Describe what makes your work distinctive.'),
        padding: 40,
        headingSize: 48,
        background: accent,
        textColor: '#ffffff',
      },
    ];
  if (pattern === 'Gallery')
    return [1, 2, 3].map((i) => ({
      ...newNode(uid(), 'image'),
      name: 'Image ' + i,
      span: 4,
      tabletSpan: 6,
      mobileSpan: 12,
    }));
  if (pattern === 'Contact')
    return [
      {
        ...block(
          'Get in touch',
          'Share the best way for visitors to reach you.',
        ),
        background: accent,
        textColor: '#ffffff',
      },
    ];
  if (pattern === 'FAQ')
    return [
      {
        ...newNode(uid(), 'accordion', 'Frequently asked questions'),
        padding: 20,
        items: ['What do you offer?', 'How do I get started?'].map((title) => ({
          id: uid(),
          title,
          body: 'Add an answer for your visitors.',
        })),
      },
    ];
  if (pattern === 'Testimonials')
    return ['Client story', 'Customer feedback'].map((t) =>
      block(t, 'Add a quotation and attribution.', 6),
    );
  if (pattern === 'Two columns')
    return ['First column', 'Second column'].map((t) =>
      block(t, 'Add your text.', 6),
    );
  return ['Plan', 'Create', 'Deliver'].map((t) =>
    block(t, 'Describe your service.', 4),
  );
}
export function starterPages(kind: string, name: string, accent: string) {
  const portfolio = kind === 'portfolio',
    research = kind === 'research';
  const second = portfolio ? 'Work' : research ? 'Research' : 'Services';
  const pages = [
    { title: 'Home', slug: 'home' },
    { title: second, slug: second.toLowerCase() },
    { title: 'Contact', slug: 'contact' },
  ];
  let n = 0;
  const uid = () => 'starter-' + ++n;
  const values: Record<string, string> = {};
  for (const page of pages) {
    const home = page.slug === 'home';
    const nodes: CanvasNode[] = home
      ? [
          ...sectionPattern('Hero', uid, name, accent).map((item) => ({
            ...item,
            headingLevel: 1 as const,
          })),
          {
            ...newNode(uid(), 'button', 'Explore ' + second.toLowerCase()),
            linkTo: '/' + pages[1].slug,
            linkLabel: 'Explore ' + second.toLowerCase(),
            padding: 16,
          },
          ...sectionPattern(
            research ? 'Two columns' : portfolio ? 'Gallery' : 'Services',
            uid,
          ),
        ]
      : page.slug === 'contact'
        ? []
        : sectionPattern(
            portfolio ? 'Gallery' : research ? 'Two columns' : 'Services',
            uid,
          );
    const layout: CanvasLayout = {
      ...emptyLayout,
      nodes,
      order: nodes.map((i) => i.id),
      sidebar: false,
      gap: 16,
    };
    values['layout:' + page.slug] = JSON.stringify(layout);
  }
  const config: Website = {
    language: 'en',
    accent,
    footerText: name,
    form: {
      page: 'contact',
      heading: 'Get in touch',
      button: 'Send message',
      thanks: 'Thank you. Your message has been received.',
    },
  };
  return {
    ...values,
    'site:website': JSON.stringify(config),
    'site:meta-title': name,
    brand: name,
    'pages:custom': JSON.stringify(pages.slice(1)),
    'site:menu': JSON.stringify({
      groups: [
        { id: 'main', label: 'Menu', pages: pages.slice(1).map((p) => p.slug) },
      ],
    }),
  };
}
