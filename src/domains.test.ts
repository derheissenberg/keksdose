import { describe, expect, it } from 'vitest';
import { partyOf, registrableDomain } from './domains.js';

describe('registrable domain', () => {
  it('knows country suffixes, hosting suffixes and local names', () => {
    expect(registrableDomain('www.shop.example.co.uk')).toBe('example.co.uk');
    expect(registrableDomain('one.vercel.app')).toBe('one.vercel.app');
    expect(registrableDomain('shop.localhost')).toBe('shop.localhost');
    expect(registrableDomain('127.0.0.1')).toBe('127.0.0.1');
    expect(registrableDomain('.Example.com')).toBe('example.com');
  });

  it('calls a subdomain first party and a neighbour on the same host third party', () => {
    expect(partyOf('stats.example.com', 'www.example.com')).toBe('first');
    expect(partyOf('two.vercel.app', 'one.vercel.app')).toBe('third');
    expect(partyOf('example-cdn.com', 'example.com')).toBe('third');
  });
});
