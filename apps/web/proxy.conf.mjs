const target = 'http://127.0.0.1:' + (process.env.HK_API_PORT || 3000);
export default { '/health/**': { target }, '/api/**': { target } };
