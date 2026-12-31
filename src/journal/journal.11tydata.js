// The enquiry form opens with the right event already chosen for each kind of guide
const enquiry = { Weddings: "Wedding", Proposals: "Proposal" };

export default {
  layout: "article.njk",
  permalink: (data) => `/journal-${data.page.fileSlug.toLowerCase()}.html`,
  eleventyComputed: {
    enquiryType: (data) => data.enquiryType || enquiry[data.category] || "",
  },
};
