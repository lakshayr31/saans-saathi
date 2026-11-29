import { routeApi, type ServerEnv } from './api';
import { renderPage } from './page';

declare const __CLIENT_JS__: string;
declare const __CLIENT_CSS__: string;

export default {
  async fetch(request: Request, env: ServerEnv): Promise<Response> {
    try {
      const apiResponse = await routeApi(request, env);
      if (apiResponse) return apiResponse;

      const { pathname } = new URL(request.url);
      if (request.method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
        return renderPage(__CLIENT_JS__, __CLIENT_CSS__);
      }
      return new Response('Not found', {
        status: 404,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      });
    } catch (error) {
      console.error('Request failed', error);
      return new Response('Service temporarily unavailable', {
        status: 500,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      });
    }
  },
};
