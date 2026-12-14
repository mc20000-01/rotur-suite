// Rotur's other apps, opened in their own desktop window by the web wrapper.
// Anything with a native app in this repo (drive, mail, notes, beam, gate) is left out.
export const WEB_APPS = [
  { slug: 'photos', name: 'Rotur Photos', url: 'https://photos.rotur.dev', comment: 'Photo storage and sharing', keywords: 'rotur;photos;images;' },
  { slug: 'sable', name: 'Sable', url: 'https://sable.rotur.dev', comment: 'AI assistant, free every day', keywords: 'rotur;sable;ai;assistant;' },
  { slug: 'authenticator', name: 'Rotur Authenticator', url: 'https://authenticator.rotur.dev', comment: 'Two-factor authentication codes', keywords: 'rotur;authenticator;2fa;totp;' },
  { slug: 'originchats', name: 'originChats', url: 'https://originchats.com', comment: 'Self-hosted chat you can customise', keywords: 'rotur;chats;chat;messaging;' },
  { slug: 'pounce', name: 'pounce', url: 'https://pounce.rotur.dev', comment: 'Microblogging on Rotur', keywords: 'rotur;pounce;social;microblog;' },
  { slug: 'reel', name: 'reel', url: 'https://reel.rotur.dev', comment: 'Watch videos together in sync', keywords: 'rotur;reel;video;watch;' },
  { slug: 'forums', name: 'roturForums', url: 'https://forums.rotur.dev', comment: 'Community forums with voting', keywords: 'rotur;forums;community;' },
  { slug: 'embed', name: 'roturEmbed', url: 'https://embed.rotur.dev', comment: 'Rotur widgets for your website', keywords: 'rotur;embed;widgets;' },
  { slug: 'devfund', name: 'devFund', url: 'https://devfund.rotur.dev', comment: 'Crowdfund apps and features', keywords: 'rotur;devfund;crowdfund;' },
  { slug: 'connect', name: 'roturConnect', url: 'https://connect.rotur.dev', comment: 'Remote access to your computers', keywords: 'rotur;connect;remote;' },
  { slug: 'git', name: 'roturGIT', url: 'https://git.rotur.dev', comment: 'Git repository hosting', keywords: 'rotur;git;repos;' },
  { slug: 'place', name: 'roturPlace', url: 'https://place.rotur.dev', comment: 'Shared pixel canvas', keywords: 'rotur;place;pixels;canvas;' },
  { slug: 'games', name: 'roturGames', url: 'https://games.rotur.dev', comment: 'Board games against friends', keywords: 'rotur;games;board;' },
  { slug: 'gifs', name: 'Gifs', url: 'https://gifs.mistium.com', comment: 'GIF search for originChats', keywords: 'rotur;gifs;search;' },
];

export function findWebApp(slug) {
  return WEB_APPS.find((app) => app.slug === slug) || null;
}
