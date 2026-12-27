/** Promise result of executeThreeDSTwo; the native module is mocked. */
import { NativeModules } from 'react-native';
import { executeThreeDSTwo } from '../../index';

jest.mock('react-native', () => ({
  Platform: { OS: 'android' },
  NativeModules: { NiSdk: { executeThreeDSTwo: jest.fn() } },
}));

const finishWith = (...args) => {
  NativeModules.NiSdk.executeThreeDSTwo.mockImplementationOnce((_response, callback) => callback(...args));
  return executeThreeDSTwo({ reference: 'payment' });
};

describe('executeThreeDSTwo', () => {
  it('rejects with the reason when a required link is missing', async () => {
    const error = 'Missing or invalid payment response link: cnp:3ds2-authentication';
    await expect(finishWith('Failed', error)).rejects.toEqual({ status: 'Failed', error });
  });

  it.each(['Failed', 'Aborted'])('still rejects with the status alone on a plain "%s"', async (status) => {
    await expect(finishWith(status)).rejects.toEqual({ status });
  });

  it('resolves on success', async () => {
    await expect(finishWith('Success')).resolves.toEqual({ status: 'Success' });
  });
});
