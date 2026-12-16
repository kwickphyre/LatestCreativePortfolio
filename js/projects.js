/*
  Site content — edit this file to swap in your own work.
  Projects first, then the landing screen, then the Contact page at the bottom.

  Each project is a project or a series, not a single film.

    label     → a small tag above the title, e.g. 'Latest' or 'New' (optional)
    title     → large heading
    subtitle  → one line under it (client, type, year — whatever suits)
    desc      → short paragraph (or '' for none)
    vimeo     → the film that plays when the project is clicked. Paste the Vimeo
                address, or just its number; unlisted videos need the part after
                the slash too, e.g. '1182110459/80911215f9'. Leave it out and the
                project can't be opened (the pointer says "Coming soon").
    ratio     → the film's shape if it isn't 16:9, e.g. 2.39 or 9 / 16 (optional)

  Picture for the stack tile, one of:
    image: 'media/your-still.jpg'  → a still frame
    video: 'media/your-reel.mp4'   → muted looping preview
    scene: 'mountains'             → animated placeholder (used when no video/image is set)

  Images and clips live in the media folder. They can also be full https://
  addresses, as long as the host allows other sites to use them.

  Only used when project pages are switched back on (CONFIG.projectPages in js/main.js):
    overview: [...]  → the write-up under the opening image: one or more paragraphs
    details: {...}   → short facts beside the write-up, e.g. { Client: 'Knight Frank', Year: '2026' }
    gallery: [...]   → stills / clips further down the page; a nested pair sits side
                       by side, and { text: '…' } puts a paragraph between them
    slug: 'knight-frank'  → the page address (#work/knight-frank). Made from the title if left out.

  link: 'https://…'  → clicking the tile goes to this page instead

  Tiles are a wider crop than 16:9, which is what gives the image room to move
  vertically as you scroll.

  Local video/image files must be served over http (any static host, or
  `python3 -m http.server` in this folder). Browsers block WebGL from reading
  local files opened straight from disk. The placeholder scenes work either way.
*/
window.PROJECTS = [
  {
    label: 'Latest',
    title: 'Sports Videography',
    subtitle: 'Coming soon',
    desc: '', // add a short paragraph here
    vimeo: 'https://vimeo.com/1255648360',
    image: 'media/sports-videography.jpg', // the film's Vimeo thumbnail
    details: { Year: '2026' }
  },
  {
    title: 'Knight Frank',
    subtitle: 'Socials content, corporate events, animation · 2025–present',
    desc: 'Producing video across social media, editorial and corporate projects, from shoots at the Baker Street studio to animated research papers and live events. Delivering a range of video work that meets the needs of multiple stakeholders.',
    vimeo: 'https://vimeo.com/1182110459/80911215f9',
    image: 'media/knight-frank.png',
    details: { Client: 'Knight Frank', Year: '2025–present' }
  },
  {
    title: 'Mixmag France',
    subtitle: 'Live music events · 2023',
    desc: 'Coordinated the filming of live music events and multi-camera productions. Working across complex setups and challenging locations to deliver seamless coverage that captured the energy of each event.',
    vimeo: 'https://vimeo.com/925642293/57a8868007',
    image: 'media/mixmag-france.jpg',
    details: { Client: 'Mixmag France', Year: '2023' }
  },
  {
    title: 'Emerging Artists',
    subtitle: 'Music videos · promotional material for new artists',
    desc: 'Directed and produced by myself, from concept through to delivery. Creating distinctive promotional videos for emerging artists, tailored specifically to their sound, style and identity.',
    vimeo: 'https://vimeo.com/1044851150/8ed1cac48d',
    image: 'media/emerging-artists.webp'
  }
];

/*
  Landing screen: a full-screen clip with your name over it. The first scroll slides
  it up and the project stack follows, running through every project once before it
  lands on the first.
    video / image → your showreel (muted, looping), e.g. 'media/reel.mp4'.
                    Leave both out and it cuts between the project pictures.
    eyebrow, title, sub → the text over it (any can be left out)
  Set `window.INTRO = null;` to open straight onto the stack instead.
*/
window.INTRO = {
  eyebrow: 'Video portfolio',
  title: 'Harry Goddard',
  sub: 'Videographer — music videos, live events, sport and brand content.',
  video: 'media/showreel.mp4'
};

/*
  Contact page: a short description and contact details, with your portrait on the right.
    desc     → one or more paragraphs (an array, or a string with blank lines between)
    links    → shown on an "Elsewhere" line, e.g. { label: 'Instagram', url: 'https://…' }
               (none yet, so the line is hidden)
    portrait → your photo, e.g. 'media/portrait.jpg' (4:5 works best; others are cropped to fit).
               Leave empty to show the placeholder.
*/
window.ABOUT = {
  title: 'Need help with an idea?',
  desc: [
    'I’d love to hear from you. Whether you have a question, would like to discuss a project, or simply want to get in touch, please feel free to reach out using the email address below. I’ll get back to you as soon as possible.'
  ],
  email: 'harrygoddardvideo@gmail.com',
  links: [],
  portrait: 'media/portrait.png'
};
