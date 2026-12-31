// The Shop stays hidden (out of Google, the sitemap and the menu) until "shopLive" is true in src/_data/site.json.
export default {
  eleventyComputed: {
    noindex: (data) => !data.site.shopLive,
  },
};
