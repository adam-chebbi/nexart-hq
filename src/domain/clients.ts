// Client search options (PRD 10.6). Keep categories in sync with src-tauri/src/clients.rs.

export const CATEGORIES: { id: string; label: string }[] = [
  { id: "dentist", label: "Dentists" },
  { id: "doctor", label: "Doctors" },
  { id: "pharmacy", label: "Pharmacies" },
  { id: "hairdresser", label: "Hairdressers" },
  { id: "beauty", label: "Beauty salons" },
  { id: "restaurant", label: "Restaurants" },
  { id: "cafe", label: "Cafés" },
  { id: "bakery", label: "Bakeries" },
  { id: "hotel", label: "Hotels" },
  { id: "gym", label: "Gyms" },
  { id: "florist", label: "Florists" },
  { id: "clothes", label: "Clothes shops" },
  { id: "accountant", label: "Accountants" },
  { id: "lawyer", label: "Lawyers" },
  { id: "estate_agent", label: "Estate agents" },
  { id: "architect", label: "Architects" },
  { id: "it", label: "IT companies" },
  { id: "car_repair", label: "Car repair shops" },
];

/**
 * A short reminder of contact rules per country. General information only,
 * written cautiously; the screen says it is not legal advice.
 */
export const COUNTRIES: { code: string; name: string; rule: string }[] = [
  { code: "FR", name: "France", rule: "Business emails to a company address are allowed if the message is relevant to their work, says who you are and offers an easy way to refuse. GDPR applies to the names of people." },
  { code: "BE", name: "Belgium", rule: "GDPR applies. Prefer a company's general address, say who you are, and honour every refusal at once." },
  { code: "CH", name: "Switzerland", rule: "Unsolicited mass emails need consent, so send few, personal messages, say who you are and offer an easy way to refuse." },
  { code: "CA", name: "Canada", rule: "CASL: commercial emails need consent; an address published by the business, with no notice refusing messages, can count if the message is about their work. Always include a way to refuse." },
  { code: "GB", name: "United Kingdom", rule: "Emails to companies are allowed; to sole traders and partnerships they need consent. Say who you are and offer a way to refuse." },
  { code: "US", name: "United States", rule: "CAN-SPAM: honest subject line, your postal address, and a working way to refuse, honoured within 10 business days." },
  { code: "DE", name: "Germany", rule: "Advertising emails need prior consent, even to businesses, and cold calls need at least presumed consent. Prefer a letter, or a contact form the business offers for such requests." },
  { code: "TN", name: "Tunisia", rule: "Personal data law (2004) applies to people's names and details. Say who you are and stop at the first refusal." },
  { code: "", name: "Another country", rule: "Check the local rules for business messages. Always say who you are, keep it relevant and stop at the first refusal." },
];
