import { StreamLanguage } from '@codemirror/language';
import type { StringStream } from '@codemirror/language';

interface DraMarkState {
  inFrontmatter: boolean;
  frontmatterClosed: boolean;
  inCommentBlock: boolean;
  inSong: boolean;
  inBlockTechCue: boolean;
}

const dramarkParser = {
  startState(): DraMarkState {
    return {
      inFrontmatter: false,
      frontmatterClosed: false,
      inCommentBlock: false,
      inSong: false,
      inBlockTechCue: false,
    };
  },

  token(stream: StringStream, state: DraMarkState): string | null {
    if (state.inFrontmatter) {
      if (stream.sol() && stream.match(/^---\s*$/)) {
        state.inFrontmatter = false;
        state.frontmatterClosed = true;
        return 'meta';
      }
      stream.skipToEnd();
      return 'meta';
    }
    if (!state.frontmatterClosed && stream.sol() && stream.match(/^---\s*$/)) {
      state.inFrontmatter = true;
      return 'meta';
    }

    if (state.inCommentBlock) {
      if (stream.sol() && stream.match(/^\s*%%\s*$/)) {
        state.inCommentBlock = false;
        return 'comment';
      }
      stream.skipToEnd();
      return 'comment';
    }
    if (stream.sol() && stream.match(/^\s*%%\s*$/)) {
      state.inCommentBlock = true;
      return 'comment';
    }

    if (state.inBlockTechCue) {
      if (stream.sol() && stream.match(/^\s*(?:>>>|<<<)\s*$/)) {
        state.inBlockTechCue = false;
        return 'keyword';
      }
      stream.skipToEnd();
      return 'string';
    }
    if (stream.sol() && stream.match(/^\s*<<<(?!<)/)) {
      state.inBlockTechCue = true;
      stream.skipToEnd();
      return 'keyword';
    }

    if (state.inSong) {
      if (stream.sol() && stream.match(/^\$\$\s*$/)) {
        state.inSong = false;
        return 'keyword';
      }
    } else if (stream.sol() && stream.match(/^\$\$(?:\s+.*)?$/)) {
      state.inSong = true;
      return 'keyword';
    }

    if (stream.sol() && stream.match(/^\s*%(?!%).*$/)) {
      return 'comment';
    }

    if (stream.sol() && stream.match(/^@@/)) {
      return 'keyword';
    }
    if (stream.sol() && stream.match(/^@/)) {
      stream.match(/^(\S+(?:\s+\S+)*)/);
      return 'name';
    }

    if (stream.sol() && stream.match(/^!!\s*$/)) {
      return 'keyword';
    }

    if (stream.sol() && stream.match(/^=\s+(.*)$/)) {
      return 'string';
    }

    if (stream.sol() && stream.match(/^(?:---|\*\*\*)\s*$/)) {
      return 'keyword';
    }

    if (stream.match(/(?<=\s)%(?!%).*$/)) {
      return 'comment';
    }

    if (stream.match(/\$[^$]+\$/)) {
      return 'string';
    }

    if (stream.match(/<<[^>]+>>/)) {
      return 'atom';
    }

    if (stream.match(/{[^}]+}/) || stream.match(/｛[^｝]+｝/)) {
      return 'operator';
    }

    stream.next();
    return null;
  },
};

export const dramarkLanguage = StreamLanguage.define(dramarkParser);
