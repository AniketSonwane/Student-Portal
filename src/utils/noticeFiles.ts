export const compressImageFile = (file: File): Promise<{ name: string; type: string; base64: string }> => {
    return new Promise((resolve) => {
      if (!file.type.startsWith('image/')) {
        const reader = new FileReader();
        reader.onload = () => {
          resolve({
            name: file.name,
            type: file.type || 'application/octet-stream',
            base64: reader.result as string,
          });
        };
        reader.onerror = () => resolve({ name: file.name, type: file.type, base64: '' });
        reader.readAsDataURL(file);
        return;
      }

      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          const MAX_DIMENSION = 1600;
          let width = img.width;
          let height = img.height;

          if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
            if (width > height) {
              height = Math.round((height * MAX_DIMENSION) / width);
              width = MAX_DIMENSION;
            } else {
              width = Math.round((width * MAX_DIMENSION) / height);
              height = MAX_DIMENSION;
            }
          }

          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, width, height);
            const mime = file.type === 'image/png' ? 'image/jpeg' : file.type;
            const compressedBase64 = canvas.toDataURL(mime, 0.82);
            resolve({
              name: file.name,
              type: mime,
              base64: compressedBase64,
            });
          } else {
            resolve({
              name: file.name,
              type: file.type,
              base64: e.target?.result as string,
            });
          }
        };
        img.onerror = () => {
          resolve({
            name: file.name,
            type: file.type,
            base64: e.target?.result as string,
          });
        };
        img.src = e.target?.result as string;
      };
      reader.readAsDataURL(file);
    });
  };
