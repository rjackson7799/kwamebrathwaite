-- Adds the client's Vol. 1 newsletter as a reusable template.
-- Run after 2026-12-29-newsletter-module.sql. Safe to run twice: an existing
-- template with this name is left alone. Nothing is sent.
--
-- Left blank on purpose, so it cannot be sent until they are filled in: the
-- three photos, the donation link and the documentary link.

INSERT INTO newsletter_templates (name, subject, preview_text, blocks)
VALUES (
  'Year in review (Vol. 1)',
  'A Year in Review: Kwame Brathwaite Archive',
  'Highlights from 2026, and where to see Kwame’s work in 2027.',
  $vol1$[
  {
    "id": "vol1-1",
    "type": "heading",
    "text": "A Year in Review: Kwame Brathwaite Archive | 2026"
  },
  {
    "id": "vol1-2",
    "type": "photos",
    "photos": []
  },
  {
    "id": "vol1-3",
    "type": "text",
    "html": "<p>As a new year begins, we’re taking a moment to wish you well and celebrate all that happened in 2026. Kwame’s photographs reached new audiences around the world, entered the permanent collections of important institutions, and continued to spark conversations about photography, fashion, music, culture and social change.</p><p>We are deeply grateful to the curators, museums, collaborators, supporters and friends who continue to champion Kwame’s work and help carry his legacy forward. None of this happens alone, and we thank you for being part of the journey.</p><p>In 2027, we are excited about the new opportunities ahead. Most importantly, we remain committed to preserving Kwame’s archive, expanding access to his work and ensuring that his contribution to visual culture and history continues to inspire future generations and connect us to each other. As we continue to explore new projects and ways to engage, we welcome your support and potential partnership.</p><p>The Kwame Brathwaite Archive is a 501(c)(3), and donations are tax-deductible.</p>"
  },
  {
    "id": "vol1-4",
    "type": "button",
    "label": "Support the Archive",
    "url": ""
  },
  {
    "id": "vol1-5",
    "type": "heading",
    "text": "The Documentary"
  },
  {
    "id": "vol1-6",
    "type": "text",
    "html": "<p><em>Black Is Beautiful: The Kwame Brathwaite Story</em>, directed by Yemi Bamiro, premiered in competition at the BFI London Film Festival and is now streaming on BBC iPlayer in the UK.</p><p>The documentary also won the award for Best Documentary at the Pan African Film Festival, American Black Film Festival, Martha’s Vineyard African American Film Festival and Oak Park Film Festival, among others. The film was also featured as part of NEXUS Art Week in partnership with MoAD and SFMOMA in San Francisco. The film continues to bring Kwame’s story, vision and cultural impact to new audiences, offering an intimate look at the life and work behind the photographs.</p>"
  },
  {
    "id": "vol1-7",
    "type": "button",
    "label": "About the documentary",
    "url": ""
  },
  {
    "id": "vol1-8",
    "type": "heading",
    "text": "Exhibitions"
  },
  {
    "id": "vol1-9",
    "type": "text",
    "html": "<p>Throughout 2026, Kwame’s work was featured in exhibitions across the United States and internationally, reaching audiences in France, Los Angeles and beyond.</p><p>Kwame’s photographs also continued to find a permanent home in major museum collections, further ensuring that these photographs will be accessible to generations of students, scholars and visitors.</p><p>In 2026 our solo exhibition, <em>Revolutionary Movements</em>, curated by Siddhartha Shah, Lisa Crossman, Grace Deveney and the Archive, opened at the Mead at Amherst College. “Brathwaite’s images intimate the powerful and transformative ways that action can convey joy, beauty, strength, and hope, even in charged moments.” – The Mead Museum</p><p>Our first international solo touring exhibition, curated by François Cheval and Yasmine Chemali, <em>Kwame Brathwaite: Black Is Beautiful</em> is now on view at the third location, Maison Robert Doisneau. This project has been awarded the Bicentennial of Photography label by the Ministry of Culture and is part of the official Bicentennial program from September 1, 2026, to September 30, 2027.</p><p>Our solo exhibition <em>You &amp; I</em> at Philip Martin Gallery was co-curated by Jesse Williams and Kwame S. Brathwaite in collaboration with For Freedoms. With an opening reception featuring a conversation moderated by Marc Bamuthi Joseph and performances at the Ford Theater the following night with Aja Monet, Marc Bamuthi Joseph, Xiuhtezcatl and Kai The Universe, the weekend celebrated the diversity that makes America beautiful.</p>"
  },
  {
    "id": "vol1-10",
    "type": "heading",
    "text": "The Black Is Beautiful Experience"
  },
  {
    "id": "vol1-11",
    "type": "text",
    "html": "<p>In 2026, in collaboration with Brandee Younger and Rhymshot, we released two new audio tracks, “Beauty in Bloom” and “Radiance.”</p><p>With Rhymshot, we also presented a screening and listening experience in Copenhagen at Park Bio and Sing Tehus, in collaboration with Treble Clef Audio, and a listening experience at Audium in San Francisco, in collaboration with City Eats.</p>"
  },
  {
    "id": "vol1-12",
    "type": "exhibitions",
    "title": "On View Now and Coming in 2027",
    "items": [
      {
        "title": "Kwame Brathwaite: Black Is Beautiful",
        "venue": "Maison Robert Doisneau",
        "city": "Gentilly, France",
        "dates": "Through March 14, 2027",
        "note": "",
        "link": ""
      },
      {
        "title": "DISCO",
        "venue": "Wereldmuseum Amsterdam",
        "city": "Amsterdam, Netherlands",
        "dates": "Through August 22, 2027",
        "note": "",
        "link": ""
      },
      {
        "title": "Sunday Best: The Power & The Glory of Black Style",
        "venue": "Art Gallery of Ontario",
        "city": "Toronto, Canada",
        "dates": "Through February 28, 2027",
        "note": "",
        "link": ""
      },
      {
        "title": "Giants: Art from the Dean Collection of Swizz Beatz and Alicia Keys",
        "venue": "Newfields Museum",
        "city": "Indianapolis, IN",
        "dates": "Through February 28, 2027",
        "note": "",
        "link": ""
      },
      {
        "title": "Bold & Brilliant: The Rise of Black Magazines 1930–1970",
        "venue": "Museum of Fine Arts, Houston",
        "city": "Houston, TX",
        "dates": "March 7 – May 31, 2027",
        "note": "",
        "link": ""
      },
      {
        "title": "Sunday Best",
        "venue": "Philadelphia Museum of Art",
        "city": "Philadelphia, PA",
        "dates": "April 17 – August 8, 2027",
        "note": "",
        "link": ""
      },
      {
        "title": "Giants: Art from the Dean Collection of Swizz Beatz and Alicia Keys",
        "venue": "Baltimore Museum of Art",
        "city": "Baltimore, MD",
        "dates": "April 18 – August 8, 2027",
        "note": "",
        "link": ""
      }
    ]
  },
  {
    "id": "vol1-13",
    "type": "button",
    "label": "See all exhibitions",
    "url": "https://kwamebrathwaite.com/exhibitions"
  }
]$vol1$::jsonb
)
ON CONFLICT (name) DO NOTHING;
