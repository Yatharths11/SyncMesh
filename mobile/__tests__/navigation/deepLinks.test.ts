import { parseDeepLink } from '../../src/navigation/deepLinks';

const TOKEN = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNO_-'; // 43 base64url chars
const DOC = '6F1C1A8E-3B0F-4D55-9A54-0C4F0F6D8C11';

describe('parseDeepLink', () => {
  it('understands invite links in the custom scheme and over https', () => {
    expect(parseDeepLink(`syncmesh://invite/${TOKEN}`)).toEqual({ kind: 'invite', token: TOKEN });
    expect(parseDeepLink(`https://syncmesh.app/invite/${TOKEN}?utm=x`)).toEqual({ kind: 'invite', token: TOKEN });
  });

  it('understands document links and normalises the id', () => {
    expect(parseDeepLink(`syncmesh://doc/${DOC}`)).toEqual({ kind: 'document', documentId: DOC.toLowerCase() });
  });

  it('rejects anything else', () => {
    expect(parseDeepLink(null)).toBeNull();
    expect(parseDeepLink('syncmesh://invite/short')).toBeNull();
    expect(parseDeepLink('syncmesh://doc/not-a-uuid')).toBeNull();
    expect(parseDeepLink(`syncmesh://invite/${TOKEN}/extra`)).toBeNull();
    expect(parseDeepLink(`otherapp://invite/${TOKEN}`)).toBeNull();
  });
});
