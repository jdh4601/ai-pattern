import { pathToFileURL } from 'node:url';

export interface AppPage {
  url: string;
  isAppUrl(url: string): boolean;
}

/** The only page the app shows: the bundled file, or the development server when one is given. */
export const createAppPage = (indexFile: string, devServer: string | undefined): AppPage => {
  const page = new URL(devServer ?? pathToFileURL(indexFile).href);
  return {
    url: page.href,
    isAppUrl: (url) => {
      if (!URL.canParse(url)) return false;
      const { protocol, host, pathname } = new URL(url);
      if (protocol !== page.protocol || host !== page.host) return false;
      return devServer !== undefined || pathname === page.pathname;
    },
  };
};
