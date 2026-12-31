// The starting prices shown on the site. They come from the event designer
// (designer.json), so there is only one place to change them.
import fs from "node:fs";

export default function () {
  const { occasions } = JSON.parse(fs.readFileSync("src/_data/designer.json", "utf8"));
  const low = (keep) => "£" + Math.min(...occasions.filter(keep).map((o) => o.low)).toLocaleString("en-GB");
  return {
    list: [
      { label: "Proposals", from: low((o) => o.id === "proposal"), link: "/proposals.html" },
      { label: "Showers & parties", from: low((o) => !["proposal", "wedding"].includes(o.id)), link: "/celebrations.html" },
      { label: "Weddings", from: low((o) => o.id === "wedding"), link: "/weddings.html" },
    ],
    note: "These are the starting prices for our planning. Venue hire, food and drink, flowers and decor hire are paid separately.",
  };
}
