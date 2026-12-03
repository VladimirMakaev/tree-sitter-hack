import XCTest
import SwiftTreeSitter
import TreeSitterHack

final class TreeSitterHackTests: XCTestCase {
    func testCanLoadGrammar() throws {
        let parser = Parser()
        let language = Language(language: tree_sitter_hack())
        XCTAssertNoThrow(try parser.setLanguage(language),
                         "Error loading Hack grammar")
    }
}
