import axios from 'axios';
import { configs } from '../../constants';
import { toast } from '../toast';
const API_BASE_URL = configs.AUTH_BASE_URL
const authRequest = { headers: { 'X-Client-Auth-Protocol': '2' } }

export default {
  async register() {
    try {
      const response = await axios.post(`${API_BASE_URL}/register`, undefined, authRequest);
      return response.data;
    } catch (error) {
      toast({
        title: 'Error registering',
        description: "Please try again",
        status: 'error',
        duration: 5000,
        isClosable: true,
        position: 'bottom-right',
      })
      throw new Error('Request failed during registration');
    }
  },

  async login(auth_jwt: string, otp: string, session_jwt?: string, discoverySource?: string, signal?: AbortSignal) {
    const requestBody = { auth_jwt, otp, session_jwt, discoverySource };
    const response = await axios.post(`${API_BASE_URL}/login`, requestBody, { ...authRequest, signal });
    return response.data;
  },

  async verifyEmail(email: string, signal?: AbortSignal) {
    const response = await axios.post(`${API_BASE_URL}/verify_email`, { email: email.toLowerCase() }, { ...authRequest, signal });
    return response.data;
  },

  async refresh() {
    try {
      const response = await axios.post(`${API_BASE_URL}/refresh`, undefined, authRequest);
      return response.data;
    } catch (error) {
      if (axios.isAxiosError(error) && error.response) {
        if (error.response.status === 401 || error.response.status === 403) {
          return {
            expired: true
          }
        }
      }
      return {}
    }
  },

  async embedAuth(token: string, signal?: AbortSignal) {
    try {
      const response = await axios.post(`${API_BASE_URL}/embed`, { token, handle_safely: true }, {
        headers: { ...authRequest.headers, 'X-Embedded-Client-Protocol': '1' },
        signal, timeout: 5000,
      });
      return response.data?.is_failed ? undefined : response.data;
    } catch {
      return undefined;
    }
  }
}