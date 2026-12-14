// Rotur's other apps, each built as its own local desktop app by the suite.
// Anything with a hand-written app in this repo (drive, mail, notes, beam, gate)
// is left out of this list.
export const WEB_APPS = [
  { slug: 'photos', product: 'Photos', window: 'Rotur Photos', url: 'https://photos.rotur.dev', comment: 'Photo storage and sharing', keywords: 'rotur;photos;images;', color: '#57cdac', letter: 'P' },
  { slug: 'sable', product: 'Sable', window: 'Rotur Sable', url: 'https://sable.rotur.dev', comment: 'AI assistant, free every day', keywords: 'rotur;sable;ai;assistant;', color: '#e0a54a', letter: 'S' },
  { slug: 'authenticator', product: 'Authenticator', window: 'Rotur Authenticator', url: 'https://authenticator.rotur.dev', comment: 'Two-factor authentication codes', keywords: 'rotur;authenticator;2fa;totp;', color: '#7aa2f7', letter: 'A' },
  { slug: 'originchats', product: 'originChats', window: 'Rotur originChats', url: 'https://originchats.com', comment: 'Self-hosted chat you can customise', keywords: 'rotur;chats;chat;messaging;', color: '#57cdac', letter: 'C' },
  { slug: 'pounce', product: 'Pounce', window: 'Rotur Pounce', url: 'https://pounce.rotur.dev', comment: 'Microblogging on Rotur', keywords: 'rotur;pounce;social;microblog;', color: '#e0a54a', letter: 'P' },
  { slug: 'reel', product: 'Reel', window: 'Rotur Reel', url: 'https://reel.rotur.dev', comment: 'Watch videos together in sync', keywords: 'rotur;reel;video;watch;', color: '#e07a7a', letter: 'R' },
  { slug: 'forums', product: 'Forums', window: 'Rotur Forums', url: 'https://forums.rotur.dev', comment: 'Community forums with voting', keywords: 'rotur;forums;community;', color: '#7aa2f7', letter: 'F' },
  { slug: 'embed', product: 'Embed', window: 'Rotur Embed', url: 'https://embed.rotur.dev', comment: 'Rotur widgets for your website', keywords: 'rotur;embed;widgets;', color: '#57cdac', letter: 'E' },
  { slug: 'devfund', product: 'devFund', window: 'Rotur devFund', url: 'https://devfund.rotur.dev', comment: 'Crowdfund apps and features', keywords: 'rotur;devfund;crowdfund;', color: '#e0a54a', letter: 'D' },
  { slug: 'connect', product: 'Connect', window: 'Rotur Connect', url: 'https://connect.rotur.dev', comment: 'Remote access to your computers', keywords: 'rotur;connect;remote;', color: '#7aa2f7', letter: 'C' },
  { slug: 'git', product: 'GIT', window: 'Rotur GIT', url: 'https://git.rotur.dev', comment: 'Git repository hosting', keywords: 'rotur;git;repos;', color: '#e0a54a', letter: 'G' },
  { slug: 'place', product: 'Place', window: 'Rotur Place', url: 'https://place.rotur.dev', comment: 'Shared pixel canvas', keywords: 'rotur;place;pixels;canvas;', color: '#57cdac', letter: 'P' },
  { slug: 'games', product: 'Games', window: 'Rotur Games', url: 'https://games.rotur.dev', comment: 'Board games against friends', keywords: 'rotur;games;board;', color: '#9a7ad6', letter: 'G' },
  { slug: 'gifs', product: 'Gifs', window: 'Rotur Gifs', url: 'https://gifs.mistium.com', comment: 'GIF search for originChats', keywords: 'rotur;gifs;search;', color: '#e07a7a', letter: 'G' },
];

export function findWebApp(slug) {
  return WEB_APPS.find((app) => app.slug === slug) || null;
}
