describe("Zotero.Cite", function () {
	after(function () {
		Zotero.locale = 'en-US';
	});
	
	describe("#getLocatorString()", function () {
		it("should get 'book' in en-US", function () {
			Zotero.locale = 'en-US';
			assert.equal(Zotero.Cite.getLocatorString('book'), 'Book');
		});
		
		it("should get 'sub-verbo' in en-US", function () {
			Zotero.locale = 'en-US';
			assert.equal(Zotero.Cite.getLocatorString('sub-verbo'), 'Sub verbo');
		});
		
		it("should get 'timestamp' in en-US", function () {
			Zotero.locale = 'en-US';
			assert.equal(Zotero.Cite.getLocatorString('timestamp'), 'Timestamp');
		});
		
		it("should get 'book' in fr-FR", function () {
			Zotero.locale = 'fr-FR';
			assert.equal(Zotero.Cite.getLocatorString('book'), 'Livre');
		});
	});
	
	describe("#retrieveLocale()", function () {
		it("should handle locale with script code", async function () {
			var item = new Zotero.Item;
			item.fromJSON({
				itemType: "book",
				title: "Test Book",
				edition: "2"
			});
			await item.saveTx();
			
			var style = Zotero.Styles.get('http://www.zotero.org/styles/chicago-notes-bibliography');
			var cslEngine = style.getCiteProc('sr-Latn-RS');
			
			var output = Zotero.Cite.makeFormattedBibliographyOrCitationList(cslEngine, [item], "text");
			assert.include(output, 'izd');
		});
	});
	
	describe("Juris-Lit legal jurisdictions", function () {
		it("should normalize malformed Juris-M jurisdictions before legal abbreviation rendering", async function () {
			var styleXML = `<?xml version="1.0" encoding="utf-8"?>
			<style xmlns="http://purl.org/net/xbiblio/csl" class="note" version="1.1mlz1">
			  <info>
				<title>Juris-Lit Jurisdiction Test</title>
				<id>http://www.zotero.org/styles/juris-lit-jurisdiction-test</id>
				<link href="http://www.zotero.org/styles/juris-lit-jurisdiction-test" rel="self"/>
				<updated>2026-06-18T00:00:00+00:00</updated>
			  </info>
			  <citation>
				<layout>
				  <text variable="authority" form="short"/>
				</layout>
			  </citation>
			</style>`;
			var item = new Zotero.Item;
			Zotero.Utilities.Item.itemFromCSLJSON(item, {
				id: "juris-lit-nc-case",
				type: "legal_case",
				title: "State v. Sample",
				volume: "123",
				"container-title": "N.C.",
				page: "456",
				authority: "court.appeals",
				jurisdiction: "005us:ncUnited States|US|North Carolina",
				issued: {
					"date-parts": [[2020]]
				}
			});
			await item.saveTx();
			
			assert.equal(item.getField("jurisdiction"), "us:nc");
			
			var style = new Zotero.Style(styleXML);
			var cslEngine = style.getCiteProc("en-US", "text");
			var citation = {
				citationItems: [{ id: item.id }],
				properties: {
					noteIndex: 1
				}
			};
			var output = cslEngine.previewCitationCluster(citation, [], [], "text");
			cslEngine.free();
			
			assert.include(output, "N.C. Ct. App.");
			assert.notInclude(output, "court.appeals");
		});

		it("should expose court abbreviations for case display titles", function () {
			assert.equal(
				Zotero.Cite.getAbbreviation.lookupDisplayAbbreviation(
					"us:nc",
					"institution-part",
					"court.appeals",
					"Court of Appeals"
				),
				"N.C. Ct. App."
			);
			assert.equal(
				Zotero.Cite.getAbbreviation.lookupDisplayAbbreviation(
					"us:c4:nc.wd",
					"institution-part",
					"district.court",
					"District Court"
				),
				"W.D.N.C."
			);
		});

		it("should use court abbreviations instead of reporters in case display titles", async function () {
			var item = new Zotero.Item("case");
			item.setField("caseName", "Gunter v. Southern Health Partners, Inc.");
			item.setField("reporter", "F. Supp. 3d");
			item.setField("jurisdiction", "us:c4:nc.wd");
			item.setField("court", "district.court");
			await item.saveTx();

			assert.equal(
				item.getDisplayTitle(),
				"Gunter v. Southern Health Partners, Inc. (W.D.N.C.)"
			);
			assert.notInclude(item.getDisplayTitle(), "F. Supp. 3d");
		});

		it("should prefix case display titles with litigation document data", async function () {
			var item = new Zotero.Item("case");
			item.setField("caseName", "State v. Example");
			item.setField("jurisdiction", "us:nc");
			item.setField("court", "court.appeals");
			item.setField("documentName", "Complaint");
			item.setField("documentNumber", "12");
			await item.saveTx();

			assert.equal(
				item.getDisplayTitle(),
				"Complaint (12)—State v. Example (N.C. Ct. App.)"
			);
		});
	});

	describe("Juris-Lit Litigation Indigo cases", function () {
		async function previewLitigationCase(item, citationItem = {}) {
			var style = Zotero.Styles.get("http://juris-m.github.io/styles/litigation-indigo");
			assert.isOk(style);

			var cslEngine = style.getCiteProc("en-US", "text");
			var citation = {
				citationItems: [Object.assign({ id: item.id }, citationItem)],
				properties: {
					noteIndex: 1
				}
			};
			var output = cslEngine.previewCitationCluster(citation, [], [], "text");
			cslEngine.free();
			return output;
		}

		async function previewLitigationCaseCluster(item, citationItems) {
			var style = Zotero.Styles.get("http://juris-m.github.io/styles/litigation-indigo");
			assert.isOk(style);

			var cslEngine = style.getCiteProc("en-US", "text");
			var citation = {
				citationItems: citationItems.map(citationItem => Object.assign({ id: item.id }, citationItem)),
				properties: {
					noteIndex: 1
				}
			};
			var output = cslEngine.previewCitationCluster(citation, [], [], "text");
			cslEngine.free();
			return output;
		}

		it("should render vendor-neutral cases without a court-date tail", async function () {
			var item = new Zotero.Item("case");
			item.setField("caseName", "State v. Example");
			item.setField("callNumber", "2024 NC 10");
			item.setField("jurisdiction", "us:nc");
			item.setField("court", "supreme.court");
			item.setField("dateDecided", "2024-01-05");
			await item.saveTx();

			var output = await previewLitigationCase(item);

			assert.equal(output, "State v. Example, 2024 NC 10");
		});

		it("should honor cite-time full and avoid-id form overrides", async function () {
			var item = new Zotero.Item("case");
			item.setField("caseName", "State v. Example");
			item.setField("shortTitle", "Example Short");
			item.setField("callNumber", "2024 NC 10");
			item.setField("jurisdiction", "us:nc");
			item.setField("court", "supreme.court");
			item.setField("dateDecided", "2024-01-05");
			await item.saveTx();

			assert.equal(
				await previewLitigationCaseCluster(item, [{}, {}]),
				"State v. Example, 2024 NC 10; Id."
			);
			assert.equal(
				await previewLitigationCaseCluster(item, [{}, { "juris-lit-form": "avoid-id" }]),
				"State v. Example, 2024 NC 10; Example Short, 2024 NC 10"
			);
			assert.equal(
				await previewLitigationCaseCluster(item, [{}, { "juris-lit-form": "full" }]),
				"State v. Example, 2024 NC 10; State v. Example, 2024 NC 10"
			);
		});

		it("should attach locators to litigation document prefixes", async function () {
			var item = new Zotero.Item("case");
			item.setField("caseName", "Smith v. Jones");
			item.setField("reporterVolume", "123");
			item.setField("reporter", "F.3d");
			item.setField("firstPage", "456");
			item.setField("jurisdiction", "us:c4");
			item.setField("court", "court.appeals");
			item.setField("dateDecided", "2024");
			item.setField("documentName", "Complaint");
			item.setField("documentNumber", "12");
			await item.saveTx();

			var output = await previewLitigationCase(item, { locator: "5", label: "page" });

			assert.equal(
				output,
				"Complaint (12) at 5, Smith v. Jones, 123 F.3d 456 (4th Cir. 2024)"
			);
		});

		it("should append document-level hereinafter values to first case cites and use them before short titles later", async function () {
			var item = new Zotero.Item("case");
			item.setField("caseName", "State v. Example");
			item.setField("shortTitle", "Example Short");
			item.setField("callNumber", "2024 NC 10");
			item.setField("jurisdiction", "us:nc");
			item.setField("court", "supreme.court");
			item.setField("dateDecided", "2024-01-05");
			await item.saveTx();

			var style = Zotero.Styles.get("http://juris-m.github.io/styles/litigation-indigo");
			assert.isOk(style);

			var cslEngine = style.getCiteProc("en-US", "text");
			cslEngine.sys.setDocumentHereinaftersByItemID({
				[item.id]: "Example Hereinafter"
			});

			var citation1 = {
				citationID: "juris-lit-hereinafter-1",
				citationItems: [{ id: item.id }],
				properties: {
					noteIndex: 1
				}
			};
			var citation2 = {
				citationID: "juris-lit-hereinafter-2",
				citationItems: [{ id: item.id }],
				properties: {
					noteIndex: 2
				}
			};

			var firstResult = cslEngine.processCitationCluster(citation1, [], []);
			var result = cslEngine.processCitationCluster(
				citation2,
				[[citation1.citationID, citation1.properties.noteIndex]],
				[]
			);
			cslEngine.free();

			assert.equal(firstResult[1][0][1], "State v. Example [Example Hereinafter], 2024 NC 10");
			assert.equal(result[1][0][1], "Example Hereinafter, 2024 NC 10");
		});

		it("should preserve rich text in document-level hereinafter values", async function () {
			var item = new Zotero.Item("case");
			item.setField("caseName", "State v. Example");
			item.setField("callNumber", "2024 NC 10");
			item.setField("jurisdiction", "us:nc");
			item.setField("court", "supreme.court");
			item.setField("dateDecided", "2024-01-05");
			await item.saveTx();

			var style = Zotero.Styles.get("http://juris-m.github.io/styles/litigation-indigo");
			assert.isOk(style);

			var hereinafter = '<i>Bronsteen & Fiss</i> <span style="font-variant:small-caps;">Class Action</span>';
			var cslEngine = style.getCiteProc("en-US", "text");
			cslEngine.sys.setDocumentHereinaftersByItemID({
				[item.id]: hereinafter
			});

			var citation1 = {
				citationID: "juris-lit-rich-hereinafter-1",
				citationItems: [{ id: item.id }],
				properties: {
					noteIndex: 1
				}
			};
			var citation2 = {
				citationID: "juris-lit-rich-hereinafter-2",
				citationItems: [{ id: item.id }],
				properties: {
					noteIndex: 2
				}
			};

			var firstResult = cslEngine.processCitationCluster(citation1, [], []);
			var result = cslEngine.processCitationCluster(
				citation2,
				[[citation1.citationID, citation1.properties.noteIndex]],
				[]
			);
			cslEngine.free();

			assert.equal(
				firstResult[1][0][1],
				`State v. Example [${hereinafter}], 2024 NC 10`
			);
			assert.equal(result[1][0][1], `${hereinafter}, 2024 NC 10`);
		});

		it("should append document-level hereinafter values to the cited title for book sections", async function () {
			var item = new Zotero.Item;
			item.fromJSON({
				itemType: "bookSection",
				title: "The North Carolina Constitution",
				shortTitle: "Constitution",
				bookTitle: "North Carolina Constitutional Law",
				pages: "2-30",
				date: "2012",
				creators: [
					{
						firstName: "John",
						lastName: "Orth",
						creatorType: "author"
					},
					{
						firstName: "Paul",
						lastName: "Newby",
						creatorType: "author"
					}
				]
			});
			await item.saveTx();

			var style = Zotero.Styles.get("http://juris-m.github.io/styles/litigation-indigo");
			assert.isOk(style);

			var cslEngine = style.getCiteProc("en-US", "text");
			cslEngine.sys.setDocumentHereinaftersByItemID({
				[item.id]: "Orth & Newby, Constitution"
			});

			var citation1 = {
				citationID: "juris-lit-book-section-hereinafter-1",
				citationItems: [{ id: item.id }],
				properties: {
					noteIndex: 1
				}
			};
			var citation2 = {
				citationID: "juris-lit-book-section-hereinafter-2",
				citationItems: [{ id: item.id, locator: "27", label: "page" }],
				properties: {
					noteIndex: 2
				}
			};

			var firstResult = cslEngine.processCitationCluster(citation1, [], []);
			var result = cslEngine.processCitationCluster(
				citation2,
				[[citation1.citationID, citation1.properties.noteIndex]],
				[]
			);
			cslEngine.free();

			assert.include(
				firstResult[1][0][1],
				"The North Carolina Constitution [Orth & Newby, Constitution], North Carolina Constitutional Law"
			);
			assert.notInclude(
				firstResult[1][0][1],
				"North Carolina Constitutional Law [Orth & Newby, Constitution]"
			);
			assert.equal(result[1][0][1], "Orth & Newby, Constitution, 27");
		});

		it("should render an inline error when no case citation branch matches", async function () {
			var item = new Zotero.Item("case");
			item.setField("caseName", "State v. Example");
			item.setField("jurisdiction", "us:nc");
			item.setField("court", "court.appeals");
			item.setField("dateDecided", "2024");
			await item.saveTx();

			var output = await previewLitigationCase(item);

			assert.equal(output, "[Juris-Lit: missing case citation data]");
		});
	});

	describe("Juris-Lit Litigation Indigo legal sources", function () {
		async function previewLitigationSource(cslItem, citationItem = {}) {
			var item = new Zotero.Item;
			Zotero.Utilities.Item.itemFromCSLJSON(item, cslItem);
			await item.saveTx();

			var style = Zotero.Styles.get("http://juris-m.github.io/styles/litigation-indigo");
			assert.isOk(style);

			var cslEngine = style.getCiteProc("en-US", "text");
			var citation = {
				citationItems: [Object.assign({ id: item.id }, citationItem)],
				properties: {
					noteIndex: 1
				}
			};
			var output = cslEngine.previewCitationCluster(citation, [], [], "text");
			cslEngine.free();
			return output;
		}

		it("should be an inline style", function () {
			var style = Zotero.Styles.get("http://juris-m.github.io/styles/litigation-indigo");
			assert.equal(style.class, "in-text");
		});

		it("should render stored code titles without abbreviation normalization", async function () {
			assert.equal(
				await previewLitigationSource({
					id: "juris-lit-ncgs-source-test",
					type: "legislation",
					"container-title": "N.C.G.S.",
					section: "90-21.11"
				}),
				"N.C.G.S. \u00a7\u00a090-21.11"
			);
		});

		it("should render stored rule subdivisions without a rule label", async function () {
			assert.equal(
				await previewLitigationSource({
					id: "juris-lit-admin-code-source-test",
					type: "regulation",
					"container-title": "N.C. Admin. Code",
					section: "r. 10A NCAC 13B .0101"
				}),
				"N.C. Admin. Code 10A NCAC 13B .0101"
			);
			assert.equal(
				await previewLitigationSource({
					id: "juris-lit-rules-source-test",
					type: "regulation",
					"container-title": "N.C.R. Civ. P.",
					section: "r. 9(j)"
				}),
				"N.C.R. Civ. P. 9(j)"
			);
		});

		it("should attach suffix-like cite-time pinpoints to stored compound legal locators", async function () {
			assert.equal(
				await previewLitigationSource({
					id: "juris-lit-ncgs-compound-pinpoint-test",
					type: "legislation",
					"container-title": "N.C.G.S.",
					section: "90-21.11"
				}, { locator: "(a)", label: "page" }),
				"N.C.G.S. \u00a7\u00a090-21.11(a)"
			);
			assert.equal(
				await previewLitigationSource({
					id: "juris-lit-rule-compound-pinpoint-test",
					type: "regulation",
					"container-title": "N.C. Admin. Code",
					section: "r. 10"
				}, { locator: "(a)", label: "page" }),
				"N.C. Admin. Code 10(a)"
			);
			assert.equal(
				await previewLitigationSource({
					id: "juris-lit-ncgs-compound-section-pinpoint-test",
					type: "legislation",
					"container-title": "N.C.G.S.",
					section: "90-21.11"
				}, { locator: "section (a)", label: "page" }),
				"N.C.G.S. \u00a7\u00a090-21.11(a)"
			);
		});

		it("should keep non-suffix cite-time pinpoints separate from stored legal locators", async function () {
			assert.equal(
				await previewLitigationSource({
					id: "juris-lit-ncgs-paragraph-pinpoint-test",
					type: "legislation",
					"container-title": "N.C.G.S.",
					section: "90-21.11"
				}, { locator: "2", label: "paragraph" }),
				"N.C.G.S. \u00a7\u00a090-21.11 \u00b6\u00a02"
			);
		});

		it("should parse typed paragraph locator labels on legal sources", async function () {
			var fixtures = [
				"par. 2",
				"paragraph 2",
				"\u00b6 2",
				"\u00b6\u00a02"
			];

			for (var fixture of fixtures) {
				assert.equal(
					await previewLitigationSource({
						id: "juris-lit-ncgs-typed-paragraph-pinpoint-test",
						type: "legislation",
						"container-title": "N.C.G.S.",
						section: "90-21.11"
					}, { locator: fixture, label: "page" }),
					"N.C.G.S. \u00a7\u00a090-21.11 \u00b6\u00a02",
					fixture
				);
			}
		});

		it("should render legal commentary as volume, publication name, and section only", async function () {
			assert.equal(
				await previewLitigationSource({
					id: "juris-lit-legal-commentary-source-test",
					type: "legal_commentary",
					title: "Section title should not render",
					"container-title": "Dobbs Law of Remedies",
					volume: "2",
					page: "100",
					section: "6.1",
					issued: {
						"date-parts": [[2024]]
					}
				}),
				"2 Dobbs Law of Remedies \u00a7\u00a06.1"
			);
			assert.equal(
				await previewLitigationSource({
					id: "juris-lit-legal-commentary-source-no-volume-test",
					type: "legal_commentary",
					title: "Section title should not render",
					"container-title": "Restatement (Second) of Torts",
					section: "402A"
				}),
				"Restatement (Second) of Torts \u00a7\u00a0402A"
			);
		});

		it("should normalize numeric dictionary edition labels before rendering", async function () {
			assert.equal(
				await previewLitigationSource({
					id: "juris-lit-dictionary-edition-normalization-test",
					type: "entry-dictionary",
					title: "Abandonment",
					"container-title": "Black's Law Dictionary",
					edition: "12th ed.",
					issued: {
						"date-parts": [[2024]]
					}
				}),
				"Abandonment, Black's Law Dictionary (12th ed. 2024)"
			);
		});

		it("should synthesize statute display titles from code and formatted section", async function () {
			var item = new Zotero.Item("statute");
			item.setField("code", "N.C.G.S.");
			item.setField("section", "90-21.11");
			await item.saveTx();

			assert.equal(item.getDisplayTitle(), "N.C.G.S. \u00a7\u00a090-21.11");
		});

		it("should include code numbers in fallback statute display titles", async function () {
			var item = new Zotero.Item("statute");
			item.setField("codeNumber", "42");
			item.setField("code", "U.S.C.");
			item.setField("section", "1983");
			await item.saveTx();

			assert.equal(item.getDisplayTitle(), "42 U.S.C. \u00a7\u00a01983");
		});

		it("should synthesize regulation display titles from code and formatted rule section", async function () {
			var item = new Zotero.Item("regulation");
			item.setField("code", "N.C. Admin. Code");
			item.setField("section", "r. 10A NCAC 13B .0101");
			await item.saveTx();

			assert.equal(item.getDisplayTitle(), "N.C. Admin. Code 10A NCAC 13B .0101");
		});

		it("should synthesize display titles for unsaved legal-source surrogates", function () {
			var item = new Zotero.Item;
			Zotero.Utilities.Item.itemFromCSLJSON(item, {
				id: "juris-lit-unsaved-source-display-title-test",
				type: "legislation",
				"container-title": "N.C.G.S.",
				section: "90-21.11"
			});

			assert.equal(item.getDisplayTitle(), "N.C.G.S. \u00a7\u00a090-21.11");
		});

		it("should normalize legal range words from imported CSL sections", function () {
			var item = new Zotero.Item;
			Zotero.Utilities.Item.itemFromCSLJSON(item, {
				id: "juris-lit-imported-source-range-test",
				type: "legislation",
				"container-title": "N.C.G.S.",
				section: "90-21.11to12"
			});

			assert.equal(item.getField("section"), "90-21.11\u201312");
			assert.equal(item.getDisplayTitle(), "N.C.G.S. \u00a7\u00a7\u00a090-21.11\u201312");
		});

		it("should normalize nonbreaking spaces from imported CSL sections", function () {
			var item = new Zotero.Item;
			Zotero.Utilities.Item.itemFromCSLJSON(item, {
				id: "juris-lit-imported-source-nbsp-test",
				type: "legislation",
				"container-title": "N.C.G.S.",
				section: "\u00a7\u00a090-21.11"
			});

			assert.equal(item.getField("section"), "\u00a7 90-21.11");
			assert.equal(item.getDisplayTitle(), "N.C.G.S. \u00a7\u00a090-21.11");
		});
	});

	describe("Juris-Lit citation macros", function () {
		var {
			DEFAULT_CITATION_MACROS,
			buildMacroCitation,
			matchMacroInput
		} = ChromeUtils.importESModule("chrome://zotero/content/integration/citationMacrosCore.mjs");

		it("should split compound suffix pinpoints from macro source identity", function () {
			var match = matchMacroInput(DEFAULT_CITATION_MACROS, "\\ncgs90-21.11(a) ", { requireComplete: true });
			assert.equal(match.itemData.section, "sec. 90-21.11");
			assert.equal(match.locator.label, "section");
			assert.equal(match.locator.locator, "(a)");
			assert.notInclude(match.uri, "(a)");
		});

		it("should interpret to in macro captures as a legal range separator", function () {
			var enDashMatch = matchMacroInput(DEFAULT_CITATION_MACROS, "\\ncgs90-21.11\u201312 ", { requireComplete: true });
			var toMatch = matchMacroInput(DEFAULT_CITATION_MACROS, "\\ncgs90-21.11to12 ", { requireComplete: true });
			assert.equal(toMatch.itemData.section, enDashMatch.itemData.section);
			assert.equal(toMatch.uri, enDashMatch.uri);

			var spacedMatch = matchMacroInput(DEFAULT_CITATION_MACROS, "\\ncgs90-21.11 to 12 ", { requireComplete: true });
			assert.equal(spacedMatch.itemData.section, enDashMatch.itemData.section);
			assert.equal(spacedMatch.uri, enDashMatch.uri);
		});

		it("should process matching explicit compound locator labels as pinpoints", function () {
			var match = matchMacroInput(DEFAULT_CITATION_MACROS, "\\ncgs90-21.11 section (a) ", { requireComplete: true });
			assert.equal(match.itemData.section, "sec. 90-21.11");
			assert.equal(match.locator.label, "section");
			assert.equal(match.locator.locator, "(a)");
		});

		it("should leave nonmatching explicit locator labels in the source capture", function () {
			var match = matchMacroInput(DEFAULT_CITATION_MACROS, "\\ncgs90-21.11 paragraph (a) ", { requireComplete: true });
			assert.isNull(match.locator);
			assert.equal(match.itemData.section, "sec. 90-21.11 paragraph (a)");
		});

		it("should recognize explicit compound source labels before applying defaults", function () {
			var match = buildMacroCitation({
				id: "article-test",
				itemType: "statute",
				type: "legislation",
				trigger: "art",
				fields: {
					section: {
						capture: "after",
						defaultLocatorType: "section"
					}
				},
				uri: {
					template: "juris-lit:macro:article-test:{section}",
					fields: {
						section: {
							capture: "after",
							defaultLocatorType: "section"
						}
					}
				}
			}, { before: "", after: "art. 2(a)" });
			assert.equal(match.itemData.section, "art. 2");
			assert.equal(match.locator.locator, "(a)");
		});
	});

	describe("Juris-Lit legal sections", function () {
		var styleXML = `<?xml version="1.0" encoding="utf-8"?>
		<style xmlns="http://purl.org/net/xbiblio/csl" class="note" version="1.1mlz1">
		  <info>
			<title>Juris-Lit Legal Section Test</title>
			<id>http://www.zotero.org/styles/juris-lit-legal-section-test</id>
			<link href="http://www.zotero.org/styles/juris-lit-legal-section-test" rel="self"/>
			<updated>2026-06-24T00:00:00+00:00</updated>
		  </info>
		  <locale>
			<terms>
			  <term name="section" form="symbol">
				<single>&#167;</single>
				<multiple>&#167;&#167;</multiple>
			  </term>
			  <term name="rule" form="symbol">
				<single></single>
				<multiple></multiple>
			  </term>
			</terms>
		  </locale>
			  <citation>
				<layout>
				  <choose>
					<if variable="section">
					  <group delimiter="&#160;">
						<label variable="section" form="symbol"/>
						<number variable="section"/>
					  </group>
					</if>
				  </choose>
			</layout>
		  </citation>
		</style>`;

		async function renderSection(type, section) {
			var item = new Zotero.Item;
			Zotero.Utilities.Item.itemFromCSLJSON(item, {
				id: "juris-lit-legal-section-test",
				type: type,
				title: "Test Source",
				section: section
			});
			await item.saveTx();

			var style = new Zotero.Style(styleXML);
			var cslEngine = style.getCiteProc("en-US", "text");
			var citation = {
				citationItems: [{ id: item.id }],
				properties: {
					noteIndex: 1
				}
			};
			var output = cslEngine.previewCitationCluster(citation, [], [], "text");
			cslEngine.free();
			return output;
		}

		var locatorStyleXML = `<?xml version="1.0" encoding="utf-8"?>
		<style xmlns="http://purl.org/net/xbiblio/csl" class="note" version="1.1mlz1">
		  <info>
			<title>Juris-Lit Compound Locator Test</title>
			<id>http://www.zotero.org/styles/juris-lit-compound-locator-test</id>
			<link href="http://www.zotero.org/styles/juris-lit-compound-locator-test" rel="self"/>
			<updated>2026-06-26T00:00:00+00:00</updated>
		  </info>
		  <locale>
			<terms>
			  <term name="article-locator" form="symbol">art.</term>
			  <term name="clause" form="symbol">cl.</term>
			  <term name="paragraph" form="symbol">
				<single>&#182;</single>
				<multiple>&#182;&#182;</multiple>
			  </term>
			  <term name="part" form="symbol">pt.</term>
			  <term name="rule" form="symbol">
				<single></single>
				<multiple></multiple>
			  </term>
			  <term name="section" form="symbol">
				<single>&#167;</single>
				<multiple>&#167;&#167;</multiple>
			  </term>
			  <term name="subsection" form="symbol">subsec.</term>
			</terms>
		  </locale>
		  <citation>
			<layout>
			  <group delimiter="&#160;">
				<label variable="locator" form="symbol"/>
				<number variable="locator"/>
			  </group>
			</layout>
		  </citation>
		</style>`;

		async function renderLocator(label, locator) {
			var item = new Zotero.Item("book");
			item.setField("title", "Test Source");
			await item.saveTx();

			var style = new Zotero.Style(locatorStyleXML);
			var cslEngine = style.getCiteProc("en-US", "text");
			var citation = {
				citationItems: [{ id: item.id, label: label, locator: locator }],
				properties: {
					noteIndex: 1
				}
			};
			var output = cslEngine.previewCitationCluster(citation, [], [], "text");
			cslEngine.free();
			return output;
		}

		it("should format stored statute sections without treating ASCII hyphens as ranges", async function () {
			var fixtures = [
				["90-21.11", "\u00a7\u00a090-21.11"],
				["160A-105", "\u00a7\u00a0160A-105"],
				["90-21.11to12", "\u00a7\u00a7\u00a090-21.11\u201312"],
				["90-21.11 to 12", "\u00a7\u00a7\u00a090-21.11\u201312"],
				["90-21.11\u201390-21.12", "\u00a7\u00a7\u00a090-21.11\u201321.12"],
				["90-21.11, 90-21.12", "\u00a7\u00a7\u00a090-21.11, -21.12"],
				["160A-105, 160A-106", "\u00a7\u00a7\u00a0160A-105, -106"],
				["\u00a7\u00a7 90-21.11, 90-21.12", "\u00a7\u00a7\u00a090-21.11, -21.12"],
				["secs. 160A-105", "\u00a7\u00a0160A-105"],
				["21.11, 21.12", "\u00a7\u00a7\u00a021.11, .12"],
				["90-21.11, 131E-79", "\u00a7\u00a7\u00a090-21.11, 131E-79"],
				["sec. 90-21.11", "\u00a7\u00a090-21.11"]
			];

			for (var fixture of fixtures) {
				assert.equal(await renderSection("legislation", fixture[0]), fixture[1], fixture[0]);
			}
		});

		it("should format stored regulation sections through the same section path", async function () {
			assert.equal(
				await renderSection("regulation", "160A-105, 160A-106"),
				"\u00a7\u00a7 160A-105, -106"
			);
		});

		it("should render stored rule subdivisions without a section symbol", async function () {
			assert.equal(await renderSection("regulation", "r. 10"), "10");
			assert.equal(await renderSection("regulation", "rule 10"), "10");
		});

		it("should compact suffixes inside compound cite-time locator kinds", async function () {
			var fixtures = [
				["section", "1 (a)", "\u00a7\u00a01(a)"],
				["paragraph", "4 [2]", "\u00b6\u00a04[2]"],
				["rule", "10 (a)", "10(a)"],
				["article-locator", "2 (a)", "art.\u00a02(a)"],
				["part", "3 (b)", "pt.\u00a03(b)"],
				["clause", "5 [a]", "cl.\u00a05[a]"],
				["subsection", "7 (c)", "subsec.\u00a07(c)"],
				["page", "paragraph 4 [2]", "\u00b6\u00a04[2]"]
			];

			for (var fixture of fixtures) {
				assert.equal(await renderLocator(fixture[0], fixture[1]), fixture[2], fixture[0]);
			}
		});

		it("should expand only safe stored legal section ranges for authority drafts", function () {
			var formatter = Zotero.CiteProc.CSL.Util.LegalSectionFormatter;

			assert.deepEqual(formatter.expand("21, 23"), ["21", "23"]);
			assert.deepEqual(formatter.expand("21\u201323"), ["21", "22", "23"]);
			assert.deepEqual(formatter.expand("21to23"), ["21", "22", "23"]);
			assert.deepEqual(formatter.expand("90-21\u201390-23"), ["90-21", "90-22", "90-23"]);
			assert.deepEqual(formatter.expand("90-21-23"), ["90-21-23"]);
			assert.deepEqual(formatter.expand("21A\u201321B"), []);
			assert.deepEqual(formatter.expand("1\u2013100", 10), []);
		});
	});
	
	describe("#extraToCSL()", function () {
		it("should convert Extra field values to the more restrictive citeproc-js cheater syntax", function () {
			var str1 = 'Original Date: 2017\n' // uppercase/spaces converted to lowercase/hyphens
				+ 'Archive-Place: New York\n' // allow hyphen even with title case
				+ 'Container title: Title\n' // mixed case
				+ 'DOI: 10.0/abc\n' // certain fields are uppercase
				+ 'Archive Location: Foo\n' // requires an underscore
				+ 'Original Publisher Place:  London, UK\n' // extra space OK
				+ 'Type: dataset'
				+ '\n\n'
				+ "Ignore other strings: they're not fields\n"
				+ 'This is just some text.'
			var str2 = 'original-date: 2017\n'
				+ 'archive-place: New York\n'
				+ 'container-title: Title\n'
				+ 'DOI: 10.0/abc\n'
				+ 'archive_location: Foo\n'
				+ 'original-publisher-place:  London, UK\n'
				+ 'type: dataset'
				+ '\n\n'
				+ "Ignore other strings: they're not fields\n"
				+ 'This is just some text.';
			assert.equal(Zotero.Cite.extraToCSL(str1), str2);
		});
		
		it("should convert Zotero field names to CSL fields", function () {
			var str1 = 'publicationTitle: My Publication';
			var str2 = 'container-title: My Publication';
			assert.equal(Zotero.Cite.extraToCSL(str1), str2);
		});
		
		it("should convert capitalized and spaced Zotero field names to CSL fields", function () {
			var str1 = 'Publication Title: My Publication\nDate: 1989';
			var str2 = 'container-title: My Publication\nissued: 1989';
			assert.equal(Zotero.Cite.extraToCSL(str1), str2);
		});
		
		it("should convert lowercase 'doi' to uppercase", function () {
			var str1 = 'doi: 10.0/abc';
			var str2 = 'DOI: 10.0/abc';
			assert.equal(Zotero.Cite.extraToCSL(str1), str2);
		});
		
		it("should handle a single-character field name", function () {
			var str = 'a: ';
			assert.equal(Zotero.Cite.extraToCSL(str), str);
		});
	});
	
	it("shouldn't hang during disambiguation (https://github.com/Juris-M/citeproc-js/issues/179)", async function () {
		var item1 = new Zotero.Item;
		item1.fromJSON({"key":"WB338HGS","version":0,"itemType":"journalArticle","creators":[{"firstName":"Carl G.","lastName":"de Boer","creatorType":"author"},{"firstName":"John P.","lastName":"Ray","creatorType":"author"},{"firstName":"Nir","lastName":"Hacohen","creatorType":"author"},{"firstName":"Aviv","lastName":"Regev","creatorType":"author"}],"tags":[{"tag":"CRISPR/Cas9","type":1},{"tag":"Enhancers","type":1},{"tag":"Gene regulation","type":1},{"tag":"Transcriptional regulation","type":1},{"tag":"Gene expression","type":1},{"tag":"Pooled screen","type":1},{"tag":"R","type":1}],"date":"June 3, 2020","title":"MAUDE: inferring expression changes in sorting-based CRISPR screens","journalAbbreviation":"Genome Biology","pages":"134","volume":"21","issue":"1","abstractNote":"","ISSN":"1474-760X","url":"https://doi.org/10.1186/s13059-020-02046-8","DOI":"10.1186/s13059-020-02046-8","publicationTitle":"Genome Biology","libraryCatalog":"BioMed Central","accessDate":"2021-02-17T02:40:40Z","shortTitle":"MAUDE"});
		await item1.saveTx();
		var item2 = new Zotero.Item;
		item2.fromJSON({"key":"U2L8PVTW","version":0,"itemType":"journalArticle","creators":[{"firstName":"Carl G.","lastName":"de Boer","creatorType":"author"},{"firstName":"Eeshit Dhaval","lastName":"Vaishnav","creatorType":"author"},{"firstName":"Ronen","lastName":"Sadeh","creatorType":"author"},{"firstName":"Esteban Luis","lastName":"Abeyta","creatorType":"author"},{"firstName":"Nir","lastName":"Friedman","creatorType":"author"},{"firstName":"Aviv","lastName":"Regev","creatorType":"author"}],"tags":[],"title":"Deciphering eukaryotic gene-regulatory logic with 100 million random promoters","publicationTitle":"Nature Biotechnology","rights":"2019 The Author(s), under exclusive licence to Springer Nature America, Inc.","volume":"38","issue":"1","pages":"56-65","date":"2020-01","DOI":"10.1038/s41587-019-0315-8","ISSN":"1546-1696","url":"https://www.nature.com/articles/s41587-019-0315-8","abstractNote":"","language":"en","libraryCatalog":"www.nature.com","accessDate":"2021-02-17T02:40:52Z"});
		await item2.saveTx();
		var items = [item1, item2];
		var style = Zotero.Styles.get('http://www.zotero.org/styles/elsevier-harvard');
		var cslEngine = style.getCiteProc('en-US');
		var output = Zotero.Cite.makeFormattedBibliographyOrCitationList(cslEngine, items, "html");
	});
});
