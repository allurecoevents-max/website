// The Reviews page is only built once there is a real client review on the homepage
// (src/_data/home.json, reviews > items). Until then /reviews.html goes to the homepage,
// see redirects.njk, and the footer link is hidden.
export default {
  eleventyComputed: {
    permalink: (data) => (data.home.reviews.items.length ? "/reviews.html" : false),
  },
};
